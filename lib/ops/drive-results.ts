import { createHash } from "node:crypto";
import { connectContentDrive, type DriveConnection } from "./drive-connection";
import { ContentPackError, contentResponseBytes } from "./content-pack";
import { submitWorkspaceResult } from "./workspace-results";
import { queueLessonEdit } from "./lesson-edit-plan";
import { importLessonPackage } from "./lesson-source";
import { OpsError } from "./tasks";

/**
 * Codex's scheduled jobs cannot hold the portal's bearer secret, so they hand results over
 * through one Drive folder instead. The portal's read-only service account lists that folder,
 * keeps only small JSON files created by Marc's own account, and saves each result through the
 * same validator and idempotent run-key function as POST /api/ops/workspace-results.
 * Nothing here approves, sends or changes anything outside ops_workspace_results.
 */

const FILES_URL = "https://www.googleapis.com/drive/v3/files";
const idPattern = /^[A-Za-z0-9_-]{10,200}$/;
const emailPattern = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;
const MAX_FILE_BYTES = 65_536;
const MAX_FILES = 25;
const MAX_RESULTS_PER_FILE = 20;
const LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;
export const DRIVE_RESULTS_ACTOR = "drive:results-folder";

type DriveFile = {
  id?: unknown;
  name?: unknown;
  mimeType?: unknown;
  modifiedTime?: unknown;
  version?: unknown;
  parents?: unknown;
  size?: unknown;
  owners?: { emailAddress?: unknown }[];
  lastModifyingUser?: { emailAddress?: unknown };
  md5Checksum?: unknown;
  capabilities?: { canDownload?: unknown; canEdit?: unknown };
};

export type DriveResultsOutcome = {
  configured: boolean;
  files: number;
  saved: number;
  unchanged: number;
  conflicts: number;
  invalid: number;
  skipped: number;
  /** Files that were rejected, so someone can be told. */
  problems: { trusted: boolean; name: string; reason: string }[];
};

type Options = {
  lessonDate?: string;
  folderId?: string;
  ownerEmails?: string[];
  now?: Date;
  fetch?: typeof fetch;
  connect?: (options: { allowedFileIds: string[] }) => Promise<DriveConnection>;
  submit?: (input: unknown, actor: string) => Promise<{ received_at?: string }>;
  queueEdit?: typeof queueLessonEdit;
  importLesson?: (doc: unknown) => Promise<unknown>;
};

function readConfig(options: Options) {
  const folderId = (
    options.folderId ?? process.env.OPS_RESULTS_DRIVE_FOLDER_ID ?? ""
  ).trim();
  const ownerEmails = (
    options.ownerEmails ??
    (process.env.OPS_RESULTS_DRIVE_OWNER_EMAILS ?? "").split(",")
  )
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  if (!folderId && !ownerEmails.length) return null;
  if (
    !idPattern.test(folderId) ||
    !ownerEmails.length ||
    ownerEmails.length > 5 ||
    ownerEmails.some((email) => !emailPattern.test(email))
  )
    throw new OpsError("The Drive results folder settings need checking", 409);
  return { folderId, ownerEmails };
}

async function driveText(
  url: string,
  accessToken: string,
  request: typeof fetch,
  limit: number,
) {
  const response = await request(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) return { ok: false as const, status: response.status };
  const bytes = await contentResponseBytes(response, limit);
  return {
    ok: true as const,
    text: bytes.toString("utf8"),
    md5: createHash("md5").update(bytes).digest("hex"),
  };
}

export async function importDriveResults(
  options: Options = {},
): Promise<DriveResultsOutcome> {
  const outcome: DriveResultsOutcome = {
    configured: false,
    files: 0,
    saved: 0,
    unchanged: 0,
    conflicts: 0,
    invalid: 0,
    skipped: 0,
    problems: [],
  };
  const config = readConfig(options);
  if (!config) return outcome;
  outcome.configured = true;
  const request = options.fetch ?? fetch;
  const submit = options.submit ?? submitWorkspaceResult;
  const now = options.now ?? new Date();

  let connection: DriveConnection;
  try {
    connection = await (options.connect ?? connectContentDrive)({
      allowedFileIds: [config.folderId],
    });
  } catch (error) {
    if (error instanceof ContentPackError)
      throw new OpsError(error.message, error.status);
    throw error;
  }

  const since = new Date(now.getTime() - LOOKBACK_MS).toISOString();
  if (options.lessonDate && !/^\d{4}-\d{2}-\d{2}$/.test(options.lessonDate)) throw new OpsError("Invalid lesson document date");
  const query = [
    `'${config.folderId}' in parents`,
    "trashed = false",
    `modifiedTime > '${since}'`,
    options.lessonDate ? `mimeType = 'application/vnd.google-apps.document' and name = 'CBB lesson edit ${options.lessonDate}'`
      : "(mimeType = 'application/json' or mimeType = 'text/plain' or (mimeType = 'application/vnd.google-apps.document' and name contains 'CBB Hubdoc result '))",
  ].join(" and ");
  const listUrl =
    `${FILES_URL}?` +
    new URLSearchParams({
      q: query,
      fields:
        "files(id,name,mimeType,modifiedTime,version,parents,size,owners(emailAddress),lastModifyingUser(emailAddress),md5Checksum,capabilities(canDownload,canEdit))",
      orderBy: "modifiedTime",
      pageSize: String(MAX_FILES),
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
  const listed = await driveText(
    listUrl,
    connection.accessToken,
    request,
    262_144,
  );
  if (!listed.ok)
    throw new OpsError(
      "The portal cannot list the Drive results folder. Check it is shared with the portal's reader as Viewer",
      409,
    );
  let files: DriveFile[];
  try {
    const parsed = JSON.parse(listed.text);
    files = Array.isArray(parsed?.files) ? parsed.files : [];
  } catch {
    throw new OpsError("Google returned an unreadable folder listing", 502);
  }

  if (options.lessonDate && files.length > 1) throw new OpsError("Multiple edit documents exist for this call", 409);
  for (const file of files.slice(0, MAX_FILES)) {
    outcome.files += 1;
    // Only files from Marc's own account are named in a task; anything else is counted, not described.
    const problem = (reason: string, trusted = true) =>
      outcome.problems.push({
        trusted,
        name: trusted ? String(file.name ?? "unnamed").replace(/[^A-Za-z0-9 ._:-]/g, "").slice(0, 80) : "",
        reason,
      });
    const owner = file.owners?.[0]?.emailAddress;
    // Owner alone is not enough: someone else with edit access could rewrite Marc's file.
    const editor = file.lastModifyingUser?.emailAddress;
    const size = Number(file.size ?? 0);
    const native = file.mimeType === "application/vnd.google-apps.document";
    const hubdocDate = /^CBB Hubdoc result (\d{4}-\d{2}-\d{2})$/.exec(String(file.name))?.[1];
    if (native && !(options.lessonDate ? file.name === `CBB lesson edit ${options.lessonDate}` : hubdocDate)) {
      outcome.skipped++;
      continue;
    }
    if (
      typeof file.id !== "string" ||
      !idPattern.test(file.id) ||
      typeof owner !== "string" ||
      !config.ownerEmails.includes(owner.toLowerCase()) ||
      typeof editor !== "string" ||
      (!native && (typeof file.md5Checksum !== "string" || !/^[a-f0-9]{32}$/.test(file.md5Checksum))) ||
      !config.ownerEmails.includes(editor.toLowerCase()) ||
      file.capabilities?.canDownload !== true ||
      file.capabilities?.canEdit !== false ||
      (!native && !(size > 0 && size <= MAX_FILE_BYTES))
    ) {
      outcome.skipped += 1;
      const trusted =
        typeof owner === "string" && config.ownerEmails.includes(owner.toLowerCase()) &&
        typeof editor === "string" && config.ownerEmails.includes(editor.toLowerCase());
      problem(
        !trusted
          ? "created or last changed by someone other than Marc's account"
          : file.capabilities?.canEdit !== false
            ? "shared too widely (the portal's reader must be Viewer only)"
            : "empty, larger than 64 KB or unreadable",
        trusted,
      );
      continue;
    }
    let documents: unknown[];
    if (native) {
      try {
        if (typeof file.version !== "string" || !Array.isArray(file.parents) || !file.parents.includes(config.folderId))
          throw new Error("document identity unavailable");
        const id = encodeURIComponent(file.id as string);
        const exported = await driveText(`${FILES_URL}/${id}/export?mimeType=text%2Fplain`, connection.accessToken, request, MAX_FILE_BYTES);
        if (!exported.ok) throw new Error("could not export the document");
        // Docs have no content MD5. Pin the revision, location and last editor across the export.
        const metadata = await driveText(`${FILES_URL}/${id}?fields=version,parents,trashed,lastModifyingUser(emailAddress)&supportsAllDrives=true`, connection.accessToken, request, 4096);
        const after = metadata.ok ? JSON.parse(metadata.text) : null;
        if (after?.version !== file.version || after.trashed || !after.parents?.includes(config.folderId) ||
            after.lastModifyingUser?.emailAddress !== editor) throw new Error("document changed during export");
        const payload = JSON.parse(exported.text.trim());
        if (options.lessonDate) {
          await (options.queueEdit ?? queueLessonEdit)(payload, String(file.name));
          outcome.saved++;
          continue;
        }
        if (payload?.kind !== "payments" || payload.run_key !== `hubdoc:${hubdocDate}:scheduled`)
          throw new OpsError("Hubdoc result kind or run key does not match its dated title", 400);
        documents = [payload];
      } catch (error) {
        outcome.invalid++;
        problem(error instanceof OpsError ? error.message : "the document was unreadable or changed during export");
        continue;
      }
    } else {
      try {
        const body = await driveText(
          `${FILES_URL}/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`,
          connection.accessToken,
          request,
          MAX_FILE_BYTES,
        );
        // The bytes must be the version whose owner and editor were checked above.
        if (!body.ok || body.md5 !== file.md5Checksum) {
          outcome.skipped += 1;
          problem("it could not be downloaded intact");
          continue;
        }
        const parsed = JSON.parse(body.text);
        documents = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        outcome.invalid += 1;
        problem("it is not valid JSON");
        continue;
      }
    }
    if (!documents.length || documents.length > MAX_RESULTS_PER_FILE) {
      outcome.invalid += 1;
      problem("it holds no results or too many");
      continue;
    }
    for (const document of documents) {
      // A weekly lesson handoff opens Eimear's review instead of saving a result.
      if (document && typeof document === "object" && (document as Record<string, unknown>).kind === "lesson_package") {
        try {
          await (options.importLesson ?? importLessonPackage)(document);
          outcome.saved += 1;
        } catch (error) {
          outcome.invalid += 1;
          problem(`the lesson package was refused: ${error instanceof Error ? error.message : "unknown error"}`);
        }
        continue;
      }
      try {
        const saved = await submit(document, DRIVE_RESULTS_ACTOR);
        const receivedAt = Date.parse(String(saved?.received_at ?? ""));
        // A row received well before this sweep was already imported by an earlier one.
        if (Number.isFinite(receivedAt) && receivedAt < now.getTime() - 60_000)
          outcome.unchanged += 1;
        else outcome.saved += 1;
      } catch (error) {
        if (error instanceof OpsError && error.status === 409) {
          outcome.conflicts += 1;
          problem("it reuses a run key that was already saved with different content");
        }
        else if (error instanceof OpsError && error.status === 400) {
          outcome.invalid += 1;
          problem(`a result in it was refused: ${error.message}`);
        }
        else throw error;
      }
    }
  }
  return outcome;
}
