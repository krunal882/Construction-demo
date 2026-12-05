import type { ErrorRequestHandler, RequestHandler } from "express";
import mongoose from "mongoose";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const notFound: RequestHandler = (_req, _res, next) => {
  next(new HttpError(404, "Endpoint not found"));
};

export const handleError: ErrorRequestHandler = (
  error: unknown,
  _req,
  res,
  next,
) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  let status = 500;
  let message = "An unexpected error occurred";
  if (error instanceof HttpError) {
    ({ status, message } = error);
  } else if (error instanceof ZodError) {
    status = 400;
    const issue = error.issues[0];
    message = issue
      ? [issue.path.join("."), issue.message].filter(Boolean).join(": ")
      : "Invalid request";
  } else if (error instanceof mongoose.Error.ValidationError) {
    status = 400;
    message = "Invalid resource data";
  } else if (error instanceof mongoose.Error.CastError) {
    status = 400;
    message = "Invalid resource ID or value";
  } else if (
    error instanceof mongoose.mongo.MongoServerError &&
    error.code === 11000
  ) {
    status = 409;
    message = "That email or organization slug is already in use";
  } else if (typeof error === "object" && error !== null && "type" in error) {
    if (error.type === "entity.parse.failed") {
      status = 400;
      message = "Invalid JSON body";
    } else if (error.type === "entity.too.large") {
      status = 413;
      message = "Request body exceeds the size limit";
    } else if (
      error.type === "charset.unsupported" ||
      error.type === "encoding.unsupported"
    ) {
      status = 415;
      message = "Unsupported request encoding";
    }
  }
  if (status === 500)
    console.error(
      "Request failed",
      error instanceof Error ? error.name : "Unknown error",
    );
  res.status(status).json({ success: false, message });
};
