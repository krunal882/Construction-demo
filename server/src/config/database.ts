import mongoose from "mongoose";
import { Organization } from "../models/organization.model";
import { User } from "../models/user.model";

export async function connectDatabase(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([Organization.init(), User.init()]);
}
