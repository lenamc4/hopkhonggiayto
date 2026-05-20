import express from "express";
import path from "path";
import { randomUUID } from "crypto";
import { Readable } from "stream";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";
import { google } from "googleapis";
import multer from "multer";
import { sql } from "@vercel/postgres";
import dotenv from "dotenv";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const GOOGLE_DRIVE_FOLDER_ID = process.env.GOOGLE_DRIVE_FOLDER_ID || "1UEm5D--9vK95TJwk2U41581iNj_pnl2f";
const GOOGLE_DRIVE_FOLDER_URL = `https://drive.google.com/drive/folders/${GOOGLE_DRIVE_FOLDER_ID}?usp=sharing`;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Number(process.env.MAX_UPLOAD_BYTES || 50 * 1024 * 1024) },
});

app.use(express.json({ limit: "15mb" }));
app.use((req, _res, next) => {
  const functionPrefix = "/.netlify/functions/api";
  if (req.url.startsWith(`${functionPrefix}/`)) {
    req.url = `/api/${req.url.slice(`${functionPrefix}/`.length)}`;
  } else if (req.url === functionPrefix) {
    req.url = "/api";
  }
  next();
});

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;
const isVercelPostgres = !!process.env.POSTGRES_URL;

const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "Admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "Lenam@123";
const ADMIN_DISPLAY_NAME = process.env.ADMIN_DISPLAY_NAME || "hđnd.eakar";
const DEFAULT_DELEGATE_PASSWORD = process.env.DEFAULT_DELEGATE_PASSWORD || "EaKar@2026";
const DEMO_DELEGATE_PASSWORD = process.env.DEMO_DELEGATE_PASSWORD || "Abc@123";

const DEFAULT_SETTINGS: Record<string, string> = {
  unit_name: "Họp không giấy tờ HĐND xã Ea Kar",
  sub_header: "Điều hành kỳ họp Hội đồng nhân dân xã",
  ticker_content:
    "Hệ thống họp không giấy tờ HĐND xã Ea Kar: đại biểu theo dõi lịch họp, tài liệu, điểm danh, cho ý kiến, biểu quyết và kết luận ngay trên phần mềm. | Tài liệu họp được phát hành điện tử, hạn chế in ấn giấy tờ. | Thư ký kỳ họp cập nhật biên bản và kết luận sau từng phiên họp.",
  scroll_speed: "120",
};

const JSON_FIELDS = [
  "documents",
  "votes",
  "secretaries",
  "delegates",
  "attendance",
  "opinions",
  "discussions",
  "accounts",
] as const;

type MeetingPayload = {
  id?: number;
  term?: string;
  meetingName?: string;
  meetingType?: string;
  date: string;
  session?: string;
  time?: string;
  title: string;
  agenda?: string;
  chairperson?: string;
  secretaries?: unknown;
  participants?: string;
  delegates?: unknown;
  attendance?: unknown;
  location?: string;
  status?: string;
  documents?: unknown;
  votes?: unknown;
  opinions?: unknown;
  discussions?: unknown;
  accounts?: unknown;
  minutes?: string;
  conclusions?: string;
  discussionTitle?: string;
  speakerTimerDuration?: number;
  speakerTimerRemaining?: number;
  speakerTimerRunning?: boolean;
  speakerTimerStartedAt?: string;
  currentAgenda?: string;
  operatorNotes?: string;
  projected?: boolean;
  driveSyncFolderId?: string;
  driveSyncFolderName?: string;
  driveSyncFolderPath?: string;
  driveLastSyncedAt?: string;
  fontFamily?: string;
  fontSize?: string;
  scrollSpeed?: number;
};

let sqliteDb: any = null;
let postgresReady = false;

function safeJsonString(value: unknown, fallback: unknown = []) {
  if (typeof value === "string") return value;
  if (value === undefined || value === null) return JSON.stringify(fallback);
  return JSON.stringify(value);
}

function parseJson(value: unknown, fallback: unknown = []) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

const BROKEN_TEXT_RE = /[\u00c3\u00c4\u00bb\u00ba\u007f-\u009f\ufffd]|\u00c2\u00bb|\u00c2\u00ba|\u00ef\u00bf\u00bd|\bK\?|\bh\?p|T\?i|Ch\?|di\?|bi\?u|h\u00ef\u00bf\u00bd/i;

function hasBrokenText(value: unknown) {
  return typeof value === "string" && BROKEN_TEXT_RE.test(value);
}

function cleanText(value: unknown, fallback = "") {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed || hasBrokenText(trimmed)) return fallback;
  return value;
}

function cleanTextArray(value: unknown, fallback: string[] = []) {
  const array = Array.isArray(value) ? value : fallback;
  return array.map((item) => cleanText(item, "")).filter(Boolean);
}

function normalizeDelegates(value: unknown) {
  const delegates = parseJson(value, []);
  if (!Array.isArray(delegates)) return [];
  return delegates.map((delegate) => ({
    ...delegate,
    name: cleanText(delegate?.name, "Đại biểu HĐND xã"),
    position: cleanText(delegate?.position, ""),
    group: cleanText(delegate?.group, ""),
    role: cleanText(delegate?.role, "Đại biểu"),
  }));
}

function normalizeDocuments(value: unknown) {
  const documents = parseJson(value, []);
  if (!Array.isArray(documents)) return [];
  return documents.map((document) => ({
    ...document,
    name: cleanText(document?.name, "Tài liệu kỳ họp"),
    description: cleanText(document?.description, document?.name || "Tài liệu kỳ họp"),
    category: cleanText(document?.category, "Tài liệu kỳ họp"),
  }));
}

function normalizeVotes(value: unknown) {
  const votes = parseJson(value, []);
  if (!Array.isArray(votes)) return [];
  return votes.map((vote) => ({
    ...vote,
    question: cleanText(vote?.question, "Nội dung biểu quyết"),
    status: cleanText(vote?.status, "Nháp"),
  }));
}

function normalizeDiscussions(value: unknown) {
  const discussions = parseJson(value, []);
  if (!Array.isArray(discussions)) return [];
  return discussions.map((discussion) => ({
    ...discussion,
    speaker: cleanText(discussion?.speaker, "Đại biểu HĐND xã"),
    topic: cleanText(discussion?.topic, "Nội dung thảo luận"),
    status: cleanText(discussion?.status, "Chờ phát biểu"),
  }));
}

function readGoogleServiceAccount() {
  const raw =
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON ||
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY ||
    (process.env.GOOGLE_SERVICE_ACCOUNT_BASE64
      ? Buffer.from(process.env.GOOGLE_SERVICE_ACCOUNT_BASE64, "base64").toString("utf8")
      : "");

  if (!raw) return null;

  try {
    const credentials = JSON.parse(raw);
    if (typeof credentials.private_key === "string") {
      credentials.private_key = credentials.private_key.replace(/\\n/g, "\n");
    }
    return credentials;
  } catch (err) {
    console.warn("Invalid Google service account JSON:", err);
    return null;
  }
}

function getGoogleServiceAccountInfo() {
  const credentials = readGoogleServiceAccount();
  return {
    configured: Boolean(credentials),
    serviceAccountEmail: credentials?.client_email || null,
    folderId: GOOGLE_DRIVE_FOLDER_ID,
    folderUrl: GOOGLE_DRIVE_FOLDER_URL,
  };
}

async function getDriveClient() {
  const credentials = readGoogleServiceAccount();
  if (!credentials) return null;

  const auth = new google.auth.GoogleAuth({
    credentials: credentials as any,
    scopes: ["https://www.googleapis.com/auth/drive"],
  });

  return google.drive({ version: "v3", auth });
}

function driveQueryLiteral(value: string) {
  return `'${String(value || GOOGLE_DRIVE_FOLDER_ID).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

function driveFolderUrl(folderId = GOOGLE_DRIVE_FOLDER_ID) {
  return `https://drive.google.com/drive/folders/${folderId}?usp=sharing`;
}

async function countDriveFiles(drive: any, folderId: string) {
  let pageToken: string | undefined;
  let count = 0;
  do {
    const result = await drive.files.list({
      q: `${driveQueryLiteral(folderId)} in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`,
      fields: "nextPageToken,files(id)",
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    count += result.data.files?.length || 0;
    pageToken = result.data.nextPageToken || undefined;
  } while (pageToken);
  return count;
}

async function listDriveFolders(drive: any, parentId = GOOGLE_DRIVE_FOLDER_ID) {
  let pageToken: string | undefined;
  const folders: any[] = [];
  do {
    const result = await drive.files.list({
      q: `${driveQueryLiteral(parentId)} in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: "nextPageToken,files(id,name,webViewLink,createdTime,modifiedTime)",
      orderBy: "name",
      pageSize: 100,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    folders.push(...(result.data.files || []));
    pageToken = result.data.nextPageToken || undefined;
  } while (pageToken);

  return Promise.all(
    folders.map(async (folder) => ({
      id: folder.id,
      name: folder.name,
      webViewLink: folder.webViewLink || driveFolderUrl(folder.id),
      createdTime: folder.createdTime,
      modifiedTime: folder.modifiedTime,
      fileCount: folder.id ? await countDriveFiles(drive, folder.id) : 0,
    })),
  );
}

async function listDriveFiles(drive: any, folderId = GOOGLE_DRIVE_FOLDER_ID) {
  let pageToken: string | undefined;
  const files: any[] = [];
  do {
    const result = await drive.files.list({
      q: `${driveQueryLiteral(folderId)} in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`,
      fields: "nextPageToken,files(id,name,mimeType,size,webViewLink,webContentLink,createdTime,modifiedTime,description)",
      orderBy: "name",
      pageSize: 100,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    files.push(...(result.data.files || []));
    pageToken = result.data.nextPageToken || undefined;
  } while (pageToken);
  return files;
}

function driveFileToDocument(file: any, options: { folderId: string; folderName?: string; category?: string }) {
  return {
    id: file.id ? `drive-${file.id}` : randomUUID(),
    name: file.name || "Tài liệu Drive",
    description: file.description || file.name || "Tài liệu Drive",
    size: Number(file.size || 0),
    type: file.mimeType || "application/octet-stream",
    category: options.category || "Tài liệu kỳ họp",
    isPublished: true,
    uploadedAt: file.createdTime || new Date().toISOString(),
    modifiedAt: file.modifiedTime || file.createdTime || new Date().toISOString(),
    source: "drive-sync",
    driveFileId: file.id,
    driveWebViewLink: file.webViewLink || (file.id ? `https://drive.google.com/file/d/${file.id}/view` : undefined),
    driveWebContentLink:
      file.webContentLink || (file.id ? `https://drive.google.com/uc?export=download&id=${file.id}` : undefined),
    driveFolderUrl: driveFolderUrl(options.folderId),
    driveFolderId: options.folderId,
    driveFolderName: options.folderName || "",
    storage: "google-drive",
  };
}

function buildDocumentMetadata(file: Express.Multer.File, body: Record<string, unknown>) {
  return {
    id: randomUUID(),
    name: file.originalname,
    description: String(body.description || file.originalname),
    size: file.size,
    type: file.mimetype || "application/octet-stream",
    category: String(body.category || "Tài liệu kỳ họp"),
    isPublished: true,
    uploadedAt: new Date().toISOString(),
    source: "upload",
    driveFolderUrl: GOOGLE_DRIVE_FOLDER_URL,
    driveFolderId: GOOGLE_DRIVE_FOLDER_ID,
    driveFolderName: "Thư mục Drive mặc định",
  };
}

function normalizeMeeting(row: any) {
  const fallbackTerm = "Kỳ họp HĐND xã Ea Kar khóa I";
  const fallbackMeetingName = "Kỳ họp HĐND xã Ea Kar";
  const fallbackMeetingType = "Kỳ họp HĐND";
  const fallbackDiscussionTitle = "Phiên thảo luận tại hội trường";
  const title = cleanText(row.title, fallbackMeetingName);
  return {
    id: row.id,
    term: cleanText(row.term, fallbackTerm),
    meetingName: cleanText(row.meetingName || row.meetingname || row.title, fallbackMeetingName),
    meetingType: cleanText(row.meetingType || row.meetingtype, fallbackMeetingType),
    date: row.date,
    session: cleanText(row.session, "Sáng"),
    time: cleanText(row.time, ""),
    title,
    agenda: cleanText(row.agenda, ""),
    chairperson: cleanText(row.chairperson, ""),
    secretaries: cleanTextArray(parseJson(row.secretaries, [])),
    participants: cleanText(row.participants, ""),
    delegates: normalizeDelegates(row.delegates),
    attendance: parseJson(row.attendance, {}),
    location: cleanText(row.location, ""),
    status: cleanText(row.status, "Chuẩn bị"),
    documents: normalizeDocuments(row.documents),
    votes: normalizeVotes(row.votes),
    opinions: parseJson(row.opinions, []),
    discussions: normalizeDiscussions(row.discussions),
    accounts: parseJson(row.accounts, []),
    minutes: cleanText(row.minutes, ""),
    conclusions: cleanText(row.conclusions, ""),
    discussionTitle: cleanText(row.discussionTitle || row.discussiontitle, fallbackDiscussionTitle),
    speakerTimerDuration: Number(row.speakerTimerDuration ?? row.speakertimerduration ?? 300),
    speakerTimerRemaining: Number(row.speakerTimerRemaining ?? row.speakertimerremaining ?? row.speakerTimerDuration ?? row.speakertimerduration ?? 300),
    speakerTimerRunning: Boolean(row.speakerTimerRunning ?? row.speakertimerrunning),
    speakerTimerStartedAt: row.speakerTimerStartedAt || row.speakertimerstartedat || "",
    currentAgenda: cleanText(row.currentAgenda || row.currentagenda, ""),
    operatorNotes: cleanText(row.operatorNotes || row.operatornotes, ""),
    projected: Boolean(row.projected),
    driveSyncFolderId: cleanText(row.driveSyncFolderId || row.drivesyncfolderid, ""),
    driveSyncFolderName: cleanText(row.driveSyncFolderName || row.drivesyncfoldername, ""),
    driveSyncFolderPath: cleanText(row.driveSyncFolderPath || row.drivesyncfolderpath, ""),
    driveLastSyncedAt: cleanText(row.driveLastSyncedAt || row.drivelastsyncedat, ""),
    fontFamily: row.fontFamily || row.fontfamily || "font-tahoma",
    fontSize: row.fontSize || row.fontsize || "text-base",
    scrollSpeed: Number(row.scrollSpeed ?? row.scrollspeed ?? 120),
  };
}

function normalizePayload(body: MeetingPayload) {
  return {
    term: body.term || "Kỳ họp HĐND xã Ea Kar khóa I",
    meetingName: body.meetingName || body.title || "Kỳ họp HĐND xã",
    meetingType: body.meetingType || "Kỳ họp HĐND",
    date: body.date,
    session: body.session || "Sáng",
    time: body.time || "",
    title: body.title,
    agenda: body.agenda || "",
    chairperson: body.chairperson || "",
    secretaries: safeJsonString(body.secretaries),
    participants: body.participants || "",
    delegates: safeJsonString(body.delegates),
    attendance: safeJsonString(body.attendance, {}),
    location: body.location || "",
    status: body.status || "Chuẩn bị",
    documents: safeJsonString(body.documents),
    votes: safeJsonString(body.votes),
    opinions: safeJsonString(body.opinions),
    discussions: safeJsonString(body.discussions),
    accounts: safeJsonString(body.accounts),
    minutes: body.minutes || "",
    conclusions: body.conclusions || "",
    discussionTitle: body.discussionTitle || "Phiên thảo luận tại hội trường",
    speakerTimerDuration: Number(body.speakerTimerDuration || 300),
    speakerTimerRemaining: Number(body.speakerTimerRemaining ?? body.speakerTimerDuration ?? 300),
    speakerTimerRunning: body.speakerTimerRunning ? 1 : 0,
    speakerTimerStartedAt: body.speakerTimerStartedAt || "",
    currentAgenda: body.currentAgenda || "",
    operatorNotes: body.operatorNotes || "",
    projected: body.projected ? 1 : 0,
    driveSyncFolderId: body.driveSyncFolderId || "",
    driveSyncFolderName: body.driveSyncFolderName || "",
    driveSyncFolderPath: body.driveSyncFolderPath || "",
    driveLastSyncedAt: body.driveLastSyncedAt || "",
    fontFamily: body.fontFamily || "font-tahoma",
    fontSize: body.fontSize || "text-base",
    scrollSpeed: Number(body.scrollSpeed || 120),
  };
}

async function ensurePostgresSchema() {
  if (!isVercelPostgres || postgresReady) return;

  await sql`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS meetings (
      id SERIAL PRIMARY KEY,
      term TEXT,
      "meetingName" TEXT,
      "meetingType" TEXT,
      date TEXT NOT NULL,
      session TEXT NOT NULL,
      time TEXT,
      title TEXT NOT NULL,
      agenda TEXT,
      chairperson TEXT,
      secretaries TEXT,
      participants TEXT,
      delegates TEXT,
      attendance TEXT,
      location TEXT,
      status TEXT,
      documents TEXT,
      votes TEXT,
      opinions TEXT,
      discussions TEXT,
      accounts TEXT,
      minutes TEXT,
      conclusions TEXT,
      "discussionTitle" TEXT,
      "speakerTimerDuration" INTEGER,
      "speakerTimerRemaining" INTEGER,
      "speakerTimerRunning" INTEGER,
      "speakerTimerStartedAt" TEXT,
      "currentAgenda" TEXT,
      "operatorNotes" TEXT,
      projected INTEGER,
      "driveSyncFolderId" TEXT,
      "driveSyncFolderName" TEXT,
      "driveSyncFolderPath" TEXT,
      "driveLastSyncedAt" TEXT,
      "fontFamily" TEXT,
      "fontSize" TEXT,
      "scrollSpeed" INTEGER
    )
  `;

  const alterStatements = [
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS term TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS "meetingName" TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS "meetingType" TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS secretaries TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS delegates TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS attendance TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS opinions TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS discussions TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS accounts TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS "discussionTitle" TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS "speakerTimerDuration" INTEGER`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS "speakerTimerRemaining" INTEGER`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS "speakerTimerRunning" INTEGER`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS "speakerTimerStartedAt" TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS "currentAgenda" TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS "operatorNotes" TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS projected INTEGER`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS "driveSyncFolderId" TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS "driveSyncFolderName" TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS "driveSyncFolderPath" TEXT`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS "driveLastSyncedAt" TEXT`,
  ];
  for (const statement of alterStatements) {
    await sql.query(statement);
  }

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await sql`
      INSERT INTO settings (key, value)
      VALUES (${key}, ${value})
      ON CONFLICT (key) DO NOTHING
    `;
  }
  postgresReady = true;
}

function ensureSqliteColumns(db: any) {
  const columns = db.prepare("PRAGMA table_info(meetings)").all().map((column: any) => column.name);
  const addColumn = (name: string, definition: string) => {
    if (!columns.includes(name)) db.prepare(`ALTER TABLE meetings ADD COLUMN ${name} ${definition}`).run();
  };

  addColumn("term", "TEXT");
  addColumn("meetingName", "TEXT");
  addColumn("meetingType", "TEXT");
  addColumn("secretaries", "TEXT");
  addColumn("delegates", "TEXT");
  addColumn("attendance", "TEXT");
  addColumn("opinions", "TEXT");
  addColumn("discussions", "TEXT");
  addColumn("accounts", "TEXT");
  addColumn("discussionTitle", "TEXT");
  addColumn("speakerTimerDuration", "INTEGER");
  addColumn("speakerTimerRemaining", "INTEGER");
  addColumn("speakerTimerRunning", "INTEGER");
  addColumn("speakerTimerStartedAt", "TEXT");
  addColumn("currentAgenda", "TEXT");
  addColumn("operatorNotes", "TEXT");
  addColumn("projected", "INTEGER");
  addColumn("driveSyncFolderId", "TEXT");
  addColumn("driveSyncFolderName", "TEXT");
  addColumn("driveSyncFolderPath", "TEXT");
  addColumn("driveLastSyncedAt", "TEXT");
}

async function getSqliteDb() {
  if (!sqliteDb) {
    try {
      const { default: Database } = await import("better-sqlite3");
      sqliteDb = new Database(path.join(__dirname, "meetings.db"));
      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS meetings (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          term TEXT,
          meetingName TEXT,
          meetingType TEXT,
          date TEXT NOT NULL,
          session TEXT NOT NULL,
          time TEXT,
          title TEXT NOT NULL,
          agenda TEXT,
          chairperson TEXT,
          secretaries TEXT,
          participants TEXT,
          delegates TEXT,
          attendance TEXT,
          location TEXT,
          status TEXT,
          documents TEXT,
          votes TEXT,
          opinions TEXT,
          discussions TEXT,
          minutes TEXT,
          conclusions TEXT,
          currentAgenda TEXT,
          operatorNotes TEXT,
          projected INTEGER,
          driveSyncFolderId TEXT,
          driveSyncFolderName TEXT,
          driveSyncFolderPath TEXT,
          driveLastSyncedAt TEXT,
          fontFamily TEXT,
          fontSize TEXT,
          scrollSpeed INTEGER
        );
        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT
        );
      `);
      ensureSqliteColumns(sqliteDb);

      const stmt = sqliteDb.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)");
      for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
        stmt.run(key, value);
      }
    } catch (err) {
      console.error("Failed to initialize SQLite:", err);
      throw new Error("SQLite is not available. Configure Supabase or Vercel Postgres.");
    }
  }
  return sqliteDb;
}

async function readSettings() {
  if (isVercelPostgres) {
    await ensurePostgresSchema();
    const { rows } = await sql`SELECT * FROM settings`;
    return Object.fromEntries(rows.map((row: any) => [row.key, row.value]));
  }

  if (supabase) {
    const { data, error } = await supabase.from("settings").select("*");
    if (error) throw error;
    return Object.fromEntries((data || []).map((row: any) => [row.key, row.value]));
  }

  const db = await getSqliteDb();
  const rows = db.prepare("SELECT * FROM settings").all();
  return Object.fromEntries(rows.map((row: any) => [row.key, row.value]));
}

async function writeSettings(settings: Record<string, unknown>) {
  const updates = Object.entries({
    unit_name: settings.unit_name,
    sub_header: settings.sub_header,
    ticker_content: settings.ticker_content,
    scroll_speed: settings.scroll_speed,
  }).filter(([, value]) => value !== undefined && value !== null && value !== "");

  if (isVercelPostgres) {
    await ensurePostgresSchema();
    for (const [key, value] of updates) {
      await sql`
        INSERT INTO settings (key, value)
        VALUES (${key}, ${String(value)})
        ON CONFLICT (key) DO UPDATE SET value = ${String(value)}
      `;
    }
    return;
  }

  if (supabase) {
    for (const [key, value] of updates) {
      const { error } = await supabase.from("settings").upsert({ key, value: String(value) });
      if (error) throw error;
    }
    return;
  }

  const db = await getSqliteDb();
  const stmt = db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)");
  for (const [key, value] of updates) {
    stmt.run(key, String(value));
  }
}

app.get("/api/health", async (_req, res) => {
  let database = "sqlite";
  if (isVercelPostgres) database = "vercel-postgres";
  else if (supabase) database = "supabase";
  res.json({ status: "ok", database, timestamp: new Date().toISOString() });
});

app.get("/api/drive/status", (_req, res) => {
  res.json(getGoogleServiceAccountInfo());
});

app.get("/api/drive/folders", async (req, res) => {
  try {
    const drive = await getDriveClient();
    if (!drive) {
      res.status(400).json({
        ...getGoogleServiceAccountInfo(),
        error: "Chưa cấu hình Google service account. Không thể đọc danh sách folder Drive.",
      });
      return;
    }

    const parentId = String(req.query.parentId || GOOGLE_DRIVE_FOLDER_ID);
    const folders = await listDriveFolders(drive, parentId);
    res.json({
      parentId,
      parentUrl: driveFolderUrl(parentId),
      folders,
      configured: true,
    });
  } catch (err) {
    console.error("Google Drive folder list failed:", err);
    res.status(500).json({
      ...getGoogleServiceAccountInfo(),
      error:
        "Không đọc được folder Drive. Hãy kiểm tra folder đã được chia sẻ cho service account và GOOGLE_DRIVE_FOLDER_ID đúng.",
      details: String(err),
    });
  }
});

app.get("/api/drive/files", async (req, res) => {
  try {
    const drive = await getDriveClient();
    if (!drive) {
      res.status(400).json({
        ...getGoogleServiceAccountInfo(),
        error: "Chưa cấu hình Google service account. Không thể đọc danh sách file Drive.",
      });
      return;
    }

    const folderId = String(req.query.folderId || GOOGLE_DRIVE_FOLDER_ID);
    const folderName = String(req.query.folderName || "");
    const files = await listDriveFiles(drive, folderId);
    res.json({
      folderId,
      folderUrl: driveFolderUrl(folderId),
      files: files.map((file) => driveFileToDocument(file, { folderId, folderName })),
      configured: true,
    });
  } catch (err) {
    console.error("Google Drive file list failed:", err);
    res.status(500).json({
      ...getGoogleServiceAccountInfo(),
      error:
        "Không đọc được file trong folder Drive. Hãy kiểm tra quyền chia sẻ folder cho service account.",
      details: String(err),
    });
  }
});

app.post("/api/documents/sync-from-drive", async (req, res) => {
  try {
    const drive = await getDriveClient();
    if (!drive) {
      res.status(400).json({
        ...getGoogleServiceAccountInfo(),
        error: "Chưa cấu hình Google service account. Không thể đồng bộ tài liệu từ Drive.",
      });
      return;
    }

    const folderId = String(req.body?.folderId || GOOGLE_DRIVE_FOLDER_ID);
    const folderName = String(req.body?.folderName || "");
    const category = String(req.body?.category || "Tài liệu kỳ họp");
    const files = await listDriveFiles(drive, folderId);
    const documents = files.map((file) => driveFileToDocument(file, { folderId, folderName, category }));
    res.json({
      documents,
      folderId,
      folderName,
      folderUrl: driveFolderUrl(folderId),
      syncedAt: new Date().toISOString(),
      configured: true,
    });
  } catch (err) {
    console.error("Google Drive sync failed:", err);
    res.status(500).json({
      ...getGoogleServiceAccountInfo(),
      error:
        "Không đồng bộ được tài liệu từ Drive. Hãy kiểm tra folder đã được chia sẻ cho service account.",
      details: String(err),
    });
  }
});

app.post("/api/documents/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: "Không có file tài liệu để tải lên." });
      return;
    }

    const baseDocument = buildDocumentMetadata(req.file, req.body || {});
    const drive = await getDriveClient();
    if (!drive) {
      res.json({
        ...baseDocument,
        storage: "metadata-only",
        driveConfigured: false,
        message:
          "Chưa cấu hình Google service account. Hệ thống đã lưu metadata và gắn link thư mục Drive.",
      });
      return;
    }

    try {
      const uploaded = await drive.files.create({
        requestBody: {
          name: req.file.originalname,
          parents: [GOOGLE_DRIVE_FOLDER_ID],
          description: baseDocument.description,
        },
        media: {
          mimeType: req.file.mimetype || "application/octet-stream",
          body: Readable.from(req.file.buffer),
        },
        fields: "id,name,mimeType,size,webViewLink,webContentLink",
        supportsAllDrives: true,
      });

      res.json({
        ...baseDocument,
        storage: "google-drive",
        driveConfigured: true,
        driveFileId: uploaded.data.id,
        driveWebViewLink: uploaded.data.webViewLink,
        driveWebContentLink: uploaded.data.webContentLink,
      });
    } catch (err) {
      console.error("Google Drive upload failed:", err);
      res.json({
        ...baseDocument,
        storage: "metadata-only",
        driveConfigured: true,
        driveUploadError: String(err),
        message:
          "Không tải được file lên Google Drive. Hệ thống đã lưu metadata và gắn link thư mục Drive.",
      });
    }
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.post("/api/login", (req, res) => {
  const { username, password } = req.body;
  if (username === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
    res.json({ success: true, role: "admin", username: ADMIN_DISPLAY_NAME });
    return;
  }

  if ((username === "daibieu" || username === "thanhvien") && password === DEMO_DELEGATE_PASSWORD) {
    res.json({ success: true, role: "delegate", username: "daibieu.eakar" });
    return;
  }

  if (/^db\d{3}$/i.test(String(username)) && password === DEFAULT_DELEGATE_PASSWORD) {
    res.json({ success: true, role: "delegate", username });
    return;
  }

  if ((username === "khachmoi" && password === DEMO_DELEGATE_PASSWORD) || (/^km\d{3}$/i.test(String(username)) && password === DEFAULT_DELEGATE_PASSWORD)) {
    res.json({ success: true, role: "guest", username });
    return;
  }

  res.status(401).json({ success: false, message: "Sai tài khoản hoặc mật khẩu" });
});

app.get("/api/settings", async (_req, res) => {
  try {
    const settings = await readSettings();
    res.json({ ...DEFAULT_SETTINGS, ...settings });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.post("/api/settings", async (req, res) => {
  try {
    await writeSettings(req.body);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.get("/api/meetings", async (req, res) => {
  try {
    const { start, end, status } = req.query;

    if (isVercelPostgres) {
      await ensurePostgresSchema();
      let result;
      if (start && end && status && status !== "all") {
        result = await sql`
          SELECT * FROM meetings
          WHERE date >= ${start as string} AND date <= ${end as string} AND status = ${status as string}
          ORDER BY date ASC, session ASC, time ASC
        `;
      } else if (start && end) {
        result = await sql`
          SELECT * FROM meetings
          WHERE date >= ${start as string} AND date <= ${end as string}
          ORDER BY date ASC, session ASC, time ASC
        `;
      } else {
        result = await sql`SELECT * FROM meetings ORDER BY date ASC, session ASC, time ASC`;
      }
      res.json(result.rows.map(normalizeMeeting));
      return;
    }

    if (supabase) {
      let query = supabase.from("meetings").select("*");
      if (start && end) query = query.gte("date", start).lte("date", end);
      if (status && status !== "all") query = query.eq("status", status);
      const { data, error } = await query
        .order("date", { ascending: true })
        .order("session", { ascending: true })
        .order("time", { ascending: true });
      if (error) throw error;
      res.json((data || []).map(normalizeMeeting));
      return;
    }

    const db = await getSqliteDb();
    let query = "SELECT * FROM meetings";
    const params: unknown[] = [];
    const where: string[] = [];
    if (start && end) {
      where.push("date >= ? AND date <= ?");
      params.push(start, end);
    }
    if (status && status !== "all") {
      where.push("status = ?");
      params.push(status);
    }
    if (where.length) query += ` WHERE ${where.join(" AND ")}`;
    query += " ORDER BY date ASC, session ASC, time ASC";
    const rows = db.prepare(query).all(...params);
    res.json(rows.map(normalizeMeeting));
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.post("/api/meetings", async (req, res) => {
  try {
    const item = normalizePayload(req.body);
    if (!item.date || !item.title) {
      res.status(400).json({ error: "Ngày họp và tên kỳ họp là bắt buộc." });
      return;
    }

    if (isVercelPostgres) {
      await ensurePostgresSchema();
      const { rows } = await sql`
        INSERT INTO meetings (
          term, "meetingName", "meetingType", date, session, time, title, agenda,
          chairperson, secretaries, participants, delegates, attendance, location,
          status, documents, votes, opinions, discussions, accounts, minutes, conclusions,
          "discussionTitle", "speakerTimerDuration", "speakerTimerRemaining", "speakerTimerRunning",
          "speakerTimerStartedAt", "currentAgenda", "operatorNotes", projected,
          "driveSyncFolderId", "driveSyncFolderName", "driveSyncFolderPath", "driveLastSyncedAt",
          "fontFamily", "fontSize", "scrollSpeed"
        )
        VALUES (
          ${item.term}, ${item.meetingName}, ${item.meetingType}, ${item.date}, ${item.session},
          ${item.time}, ${item.title}, ${item.agenda}, ${item.chairperson}, ${item.secretaries},
          ${item.participants}, ${item.delegates}, ${item.attendance}, ${item.location}, ${item.status},
          ${item.documents}, ${item.votes}, ${item.opinions}, ${item.discussions}, ${item.accounts}, ${item.minutes},
          ${item.conclusions}, ${item.discussionTitle}, ${item.speakerTimerDuration}, ${item.speakerTimerRemaining},
          ${item.speakerTimerRunning}, ${item.speakerTimerStartedAt}, ${item.currentAgenda}, ${item.operatorNotes},
          ${item.projected}, ${item.driveSyncFolderId}, ${item.driveSyncFolderName}, ${item.driveSyncFolderPath},
          ${item.driveLastSyncedAt}, ${item.fontFamily}, ${item.fontSize}, ${item.scrollSpeed}
        )
        RETURNING id
      `;
      res.json({ id: rows[0].id });
      return;
    }

    if (supabase) {
      const parsed: any = { ...item };
      for (const field of JSON_FIELDS) parsed[field] = parseJson(parsed[field], field === "attendance" ? {} : []);
      parsed.projected = Boolean(parsed.projected);
      parsed.speakerTimerRunning = Boolean(parsed.speakerTimerRunning);
      const { data, error } = await supabase.from("meetings").insert([parsed]).select();
      if (error) throw error;
      res.json({ id: data?.[0]?.id });
      return;
    }

    const db = await getSqliteDb();
    const info = db
      .prepare(`
        INSERT INTO meetings (
          term, meetingName, meetingType, date, session, time, title, agenda,
          chairperson, secretaries, participants, delegates, attendance, location,
          status, documents, votes, opinions, discussions, accounts, minutes, conclusions,
          discussionTitle, speakerTimerDuration, speakerTimerRemaining, speakerTimerRunning,
          speakerTimerStartedAt, currentAgenda, operatorNotes, projected,
          driveSyncFolderId, driveSyncFolderName, driveSyncFolderPath, driveLastSyncedAt,
          fontFamily, fontSize, scrollSpeed
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        item.term,
        item.meetingName,
        item.meetingType,
        item.date,
        item.session,
        item.time,
        item.title,
        item.agenda,
        item.chairperson,
        item.secretaries,
        item.participants,
        item.delegates,
        item.attendance,
        item.location,
        item.status,
        item.documents,
        item.votes,
        item.opinions,
        item.discussions,
        item.accounts,
        item.minutes,
        item.conclusions,
        item.discussionTitle,
        item.speakerTimerDuration,
        item.speakerTimerRemaining,
        item.speakerTimerRunning,
        item.speakerTimerStartedAt,
        item.currentAgenda,
        item.operatorNotes,
        item.projected,
        item.driveSyncFolderId,
        item.driveSyncFolderName,
        item.driveSyncFolderPath,
        item.driveLastSyncedAt,
        item.fontFamily,
        item.fontSize,
        item.scrollSpeed,
      );
    res.json({ id: info.lastInsertRowid });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.put("/api/meetings/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const item = normalizePayload(req.body);

    if (isVercelPostgres) {
      await ensurePostgresSchema();
      await sql`
        UPDATE meetings
        SET term = ${item.term},
            "meetingName" = ${item.meetingName},
            "meetingType" = ${item.meetingType},
            date = ${item.date},
            session = ${item.session},
            time = ${item.time},
            title = ${item.title},
            agenda = ${item.agenda},
            chairperson = ${item.chairperson},
            secretaries = ${item.secretaries},
            participants = ${item.participants},
            delegates = ${item.delegates},
            attendance = ${item.attendance},
            location = ${item.location},
            status = ${item.status},
            documents = ${item.documents},
            votes = ${item.votes},
            opinions = ${item.opinions},
            discussions = ${item.discussions},
            accounts = ${item.accounts},
            minutes = ${item.minutes},
            conclusions = ${item.conclusions},
            "discussionTitle" = ${item.discussionTitle},
            "speakerTimerDuration" = ${item.speakerTimerDuration},
            "speakerTimerRemaining" = ${item.speakerTimerRemaining},
            "speakerTimerRunning" = ${item.speakerTimerRunning},
            "speakerTimerStartedAt" = ${item.speakerTimerStartedAt},
            "currentAgenda" = ${item.currentAgenda},
            "operatorNotes" = ${item.operatorNotes},
            projected = ${item.projected},
            "driveSyncFolderId" = ${item.driveSyncFolderId},
            "driveSyncFolderName" = ${item.driveSyncFolderName},
            "driveSyncFolderPath" = ${item.driveSyncFolderPath},
            "driveLastSyncedAt" = ${item.driveLastSyncedAt},
            "fontFamily" = ${item.fontFamily},
            "fontSize" = ${item.fontSize},
            "scrollSpeed" = ${item.scrollSpeed}
        WHERE id = ${id}
      `;
      res.json({ success: true });
      return;
    }

    if (supabase) {
      const parsed: any = { ...item };
      for (const field of JSON_FIELDS) parsed[field] = parseJson(parsed[field], field === "attendance" ? {} : []);
      parsed.projected = Boolean(parsed.projected);
      parsed.speakerTimerRunning = Boolean(parsed.speakerTimerRunning);
      const { error } = await supabase.from("meetings").update(parsed).eq("id", id);
      if (error) throw error;
      res.json({ success: true });
      return;
    }

    const db = await getSqliteDb();
    db.prepare(`
      UPDATE meetings
      SET term = ?, meetingName = ?, meetingType = ?, date = ?, session = ?, time = ?,
          title = ?, agenda = ?, chairperson = ?, secretaries = ?, participants = ?,
          delegates = ?, attendance = ?, location = ?, status = ?, documents = ?,
          votes = ?, opinions = ?, discussions = ?, accounts = ?, minutes = ?, conclusions = ?,
          discussionTitle = ?, speakerTimerDuration = ?, speakerTimerRemaining = ?, speakerTimerRunning = ?,
          speakerTimerStartedAt = ?, currentAgenda = ?, operatorNotes = ?, projected = ?, fontFamily = ?, fontSize = ?,
          scrollSpeed = ?, driveSyncFolderId = ?, driveSyncFolderName = ?, driveSyncFolderPath = ?, driveLastSyncedAt = ?
      WHERE id = ?
    `).run(
      item.term,
      item.meetingName,
      item.meetingType,
      item.date,
      item.session,
      item.time,
      item.title,
      item.agenda,
      item.chairperson,
      item.secretaries,
      item.participants,
      item.delegates,
      item.attendance,
      item.location,
      item.status,
      item.documents,
      item.votes,
      item.opinions,
      item.discussions,
      item.accounts,
      item.minutes,
      item.conclusions,
      item.discussionTitle,
      item.speakerTimerDuration,
      item.speakerTimerRemaining,
      item.speakerTimerRunning,
      item.speakerTimerStartedAt,
      item.currentAgenda,
      item.operatorNotes,
      item.projected,
      item.fontFamily,
      item.fontSize,
      item.scrollSpeed,
      item.driveSyncFolderId,
      item.driveSyncFolderName,
      item.driveSyncFolderPath,
      item.driveLastSyncedAt,
      Number(id),
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.delete("/api/meetings/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (isVercelPostgres) {
      await ensurePostgresSchema();
      await sql`DELETE FROM meetings WHERE id = ${id}`;
      res.json({ success: true });
      return;
    }

    if (supabase) {
      const { error } = await supabase.from("meetings").delete().eq("id", id);
      if (error) throw error;
      res.json({ success: true });
      return;
    }

    const db = await getSqliteDb();
    const result = db.prepare("DELETE FROM meetings WHERE id = ?").run(Number(id));
    if (result.changes > 0) res.json({ success: true, changes: result.changes });
    else res.status(404).json({ success: false, message: "Không tìm thấy kỳ họp để xóa." });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

async function setupVite() {
  try {
    if (process.env.NODE_ENV !== "production") {
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
      app.use(vite.middlewares);
      console.log("Vite middleware loaded (dev)");
    } else {
      const distPath = path.join(__dirname, "dist");
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        const indexPath = path.join(distPath, "index.html");
        res.sendFile(indexPath, (err) => {
          if (err) {
            console.error("Error sending index.html:", err);
            res.status(500).send("Frontend build not found. Please run 'npm run build'.");
          }
        });
      });
    }
  } catch (err) {
    console.error("Vite setup error:", err);
  }
}

let apiReady = false;

async function initDataLayer() {
  if (apiReady) return;
  if (isVercelPostgres) await ensurePostgresSchema();
  else if (!supabase) await getSqliteDb();
  apiReady = true;
}

export async function initForServerless() {
  await initDataLayer();
  return app;
}

async function init() {
  await initDataLayer();

  await setupVite();

  if (!process.env.NETLIFY && (process.env.NODE_ENV !== "production" || !process.env.VERCEL)) {
    app.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  }
}

if (!process.env.NETLIFY) {
  init().catch((err) => {
    console.error("Failed to start server:", err);
  });
}

export default app;
