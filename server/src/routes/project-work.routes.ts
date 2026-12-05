import { Router } from "express";
import type { Environment } from "../config/env";
import * as planning from "../controllers/planning.controller";
import * as projects from "../controllers/project.controller";
import * as tasks from "../controllers/task.controller";
import { allowRoles, authenticate } from "../middleware/auth.middleware";
import {
  projectManagers,
  taskCreators,
} from "../services/project-access.service";
import { UserRole } from "../types/auth";

export function projectWorkRoutes(env: Environment) {
  const router = Router();
  const admin = allowRoles(UserRole.ORGANIZATION_ADMIN);
  const manage = allowRoles(...projectManagers);
  const create = allowRoles(...taskCreators);
  const operate = allowRoles(...taskCreators, UserRole.CONTRACTOR);
  router.use(
    ["/projects", "/phases", "/milestones", "/tasks"],
    authenticate(env),
  );

  router.get("/projects", projects.listProjects);
  router.post("/projects", admin, projects.createProject);
  router.get("/projects/team-options", admin, projects.teamOptions);
  router.get("/projects/:id", projects.getProject);
  router.patch("/projects/:id", manage, projects.updateProject);
  router.patch("/projects/:id/team", admin, projects.updateTeam);
  router.get("/projects/:projectId/team", projects.getTeam);
  router.get("/projects/:projectId/phases", planning.listPhases);
  router.post("/projects/:projectId/phases", manage, planning.createPhase);
  router.patch("/phases/:id", manage, planning.updatePhase);
  router.delete("/phases/:id", manage, planning.deletePhase);
  router.get("/projects/:projectId/milestones", planning.listMilestones);
  router.post(
    "/projects/:projectId/milestones",
    manage,
    planning.createMilestone,
  );
  router.patch("/milestones/:id", manage, planning.updateMilestone);
  router.post("/milestones/:id/submit", create, planning.submitMilestone);

  router.get("/tasks", tasks.listTasks);
  router.post("/tasks", create, tasks.createTask);
  router.get(
    "/tasks/assignee-options",
    allowRoles(UserRole.SUPER_ADMIN, ...taskCreators),
    tasks.listAssigneeOptions,
  );
  router.get("/tasks/:id", tasks.getTask);
  router.patch("/tasks/:id", manage, tasks.updateTask);
  router.patch("/tasks/:id/status", operate, tasks.updateTaskStatus);
  router.delete("/tasks/:id", manage, tasks.deleteTask(env));
  router.get("/tasks/:taskId/comments", tasks.listComments);
  router.post("/tasks/:taskId/comments", operate, tasks.createComment);
  return router;
}
