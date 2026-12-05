import mongoose from "mongoose";
import { Organization } from "../models/organization.model";
import { User } from "../models/user.model";
import { Project } from "../models/project.model";
import { Phase } from "../models/phase.model";
import { Milestone } from "../models/milestone.model";
import { Task } from "../models/task.model";
import { TaskComment } from "../models/task-comment.model";

export async function connectDatabase(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([
    Organization.init(),
    User.init(),
    Project.init(),
    Phase.init(),
    Milestone.init(),
    Task.init(),
    TaskComment.init(),
  ]);
}
