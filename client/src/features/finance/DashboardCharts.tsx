import { Box } from "@mui/material";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { budgetText, taskStatusNames, type TaskStatus } from "../../types/work";
import type { FinancialSummary } from "../../types/finance";

const compactInr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  notation: "compact",
  maximumFractionDigits: 1,
});
const primary = "#2563eb";
const contrast = "#0f766e";
const grid = "#e2e8f0";

export function BudgetComparisonChart({
  chartProjects,
}: {
  chartProjects: FinancialSummary[];
}) {
  return (
    <Box sx={{ height: Math.max(200, chartProjects.length * 38 + 52) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          layout="vertical"
          data={chartProjects}
          margin={{ right: 24, top: 4 }}
        >
          <CartesianGrid stroke={grid} horizontal={false} />
          <XAxis
            type="number"
            tickFormatter={(value) => compactInr.format(Number(value) / 100)}
            fontSize={11}
          />
          <YAxis
            type="category"
            dataKey="projectName"
            width={128}
            tickFormatter={(name: string) =>
              name.length > 19 ? name.slice(0, 18) + "…" : name
            }
            fontSize={11}
          />
          <Tooltip formatter={(value) => budgetText(Number(value))} />
          <Legend />
          <Bar
            dataKey="budgetPaise"
            name="Estimated budget"
            fill={primary}
            isAnimationActive={false}
          />
          <Bar
            dataKey="actualExpensesPaise"
            name="Actual expenses"
            fill={contrast}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </Box>
  );
}

export function ExpenseBreakdownChart({
  breakdown,
}: {
  breakdown: { name: string; amount: number }[];
}) {
  return (
    <Box sx={{ height: 215 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={breakdown} margin={{ top: 6, right: 12, left: 8 }}>
          <CartesianGrid stroke={grid} vertical={false} />
          <XAxis dataKey="name" fontSize={11} />
          <YAxis
            tickFormatter={(value) => compactInr.format(Number(value) / 100)}
            fontSize={11}
          />
          <Tooltip formatter={(value) => budgetText(Number(value))} />
          <Bar
            dataKey="amount"
            name="Actual expenses"
            fill={contrast}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </Box>
  );
}

export function TaskStatusChart({
  taskStatus,
}: {
  taskStatus: { status: TaskStatus; count: number }[];
}) {
  return (
    <Box sx={{ height: 206 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={taskStatus.map((item) => ({
            ...item,
            label: taskStatusNames[item.status],
          }))}
        >
          <CartesianGrid stroke={grid} vertical={false} />
          <XAxis dataKey="label" fontSize={11} />
          <YAxis allowDecimals={false} fontSize={11} width={34} />
          <Tooltip />
          <Bar
            dataKey="count"
            name="Tasks"
            fill={primary}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </Box>
  );
}
