import mongoose from "mongoose";
import { readEnvironment } from "./config/env";
import { Expense } from "./models/expense.model";
import { reconcileConsumptionExpenses } from "./services/expense.service";

async function run() {
  await mongoose.connect(readEnvironment().MONGODB_URI, {
    serverSelectionTimeoutMS: 10000,
  });
  await Expense.init();
  const { inserted, issues } = await reconcileConsumptionExpenses();
  console.log("Historical material expenses created:", inserted);
  for (const issue of issues) console.error(issue);
  if (issues.length) process.exitCode = 1;
}

run()
  .catch(() => {
    console.error(
      "Material expense reconciliation failed. Check database connectivity and expense indexes.",
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
