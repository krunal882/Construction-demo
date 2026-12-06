import { mkdir, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { extname, resolve } from "node:path";
import multer from "multer";
import type { RequestHandler } from "express";
import type { Environment } from "../config/env";
import { HttpError } from "../middleware/error.middleware";

export type UploadStorage = Pick<Environment, "UPLOAD_DIR">;

function uploadDirectory(env: UploadStorage) {
  return resolve(env.UPLOAD_DIR ?? ".uploads");
}

export function uploadPath(env: UploadStorage, name: string) {
  if (!/^[a-f0-9-]{36}$/.test(name))
    throw new HttpError(404, "File unavailable");
  return resolve(uploadDirectory(env), name);
}

export function receiveUpload(env: Environment): RequestHandler {
  const receive = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: env.MAX_UPLOAD_SIZE ?? 10 * 1024 * 1024,
      files: 1,
      fields: 6,
      fieldSize: 2048,
      fieldNameSize: 40,
      parts: 8,
      headerPairs: 20,
    },
  }).single("file");
  return (req, res, next) =>
    receive(req, res, (error) => {
      if (error instanceof multer.MulterError) {
        next(
          new HttpError(
            error.code === "LIMIT_FILE_SIZE" ? 413 : 400,
            error.code === "LIMIT_FILE_SIZE"
              ? "File exceeds the upload size limit"
              : "Invalid multipart upload",
          ),
        );
      } else if (error) {
        next(new HttpError(400, "Invalid multipart upload"));
      } else next();
    });
}

export async function validateFile(file: Express.Multer.File | undefined) {
  if (!file?.size) throw new HttpError(400, "Select a nonempty file");
  const originalName = (file.originalname.split(/[\\/]/).pop() ?? "")
    .replace(/[^\p{L}\p{N} ()._-]/gu, "_")
    .replace(/^\.+/, "")
    .slice(-160);
  const extension = extname(originalName).toLowerCase();
  const allowed: Record<string, string> = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
  };
  const { fileTypeFromBuffer } = await import("file-type");
  const signature = await fileTypeFromBuffer(file.buffer).catch(
    () => undefined,
  );
  const content = file.buffer;
  const hasTrailer =
    signature?.ext === "pdf"
      ? /%%EOF\s*$/.test(content.subarray(-1024).toString("latin1"))
      : signature?.ext === "jpg"
        ? content.length > 16 &&
          content.subarray(-2).equals(Buffer.from([255, 217]))
        : signature?.ext === "png"
          ? content.length >= 45 &&
            content.subarray(-8, -4).toString() === "IEND"
          : signature?.ext === "webp"
            ? content.length >= 20 &&
              content.readUInt32LE(4) + 8 === content.length
            : false;
  if (
    !signature ||
    !hasTrailer ||
    allowed[extension] !== signature.mime ||
    file.mimetype !== signature.mime
  ) {
    throw new HttpError(
      415,
      "Use a valid PDF, JPEG, PNG or WebP file with the matching extension",
    );
  }
  return { originalName, size: file.size, mimeType: signature.mime };
}

export async function storeUpload(env: UploadStorage, content: Buffer) {
  const name = randomUUID();
  await mkdir(uploadDirectory(env), { recursive: true, mode: 0o700 });
  try {
    await writeFile(uploadPath(env, name), content, {
      flag: "wx",
      mode: 0o600,
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST")
      await removeUpload(env, name);
    throw error;
  }
  return name;
}

export async function removeUpload(env: UploadStorage, name: string) {
  try {
    await unlink(uploadPath(env, name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      console.error("Document file cleanup failed");
  }
}
