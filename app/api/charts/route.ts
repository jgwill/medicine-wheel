import { NextResponse } from "next/server";
import * as fs from "fs";
import * as path from "path";
import { settleStewardship, type WheelChart } from "@medicine-wheel/ontology-core/stc-contract";

function getChartsFile(): string {
  const dataDir = process.env.MW_DATA_DIR ?? path.join(process.cwd(), ".mw", "store");
  return path.join(dataDir, "charts.jsonl");
}

function readJsonl<T>(filePath: string): T[] {
  if (!fs.existsSync(filePath)) return [];
  const content = fs.readFileSync(filePath, "utf-8");
  return content
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as T);
}

function appendJsonl<T>(filePath: string, item: T): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(filePath, JSON.stringify(item) + "\n", "utf-8");
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const direction = searchParams.get("direction");

    let charts = readJsonl<any>(getChartsFile());

    if (direction) {
      charts = charts.filter((c) => c.direction === direction);
    }

    charts.sort(
      (a: any, b: any) =>
        Date.parse(b.updated_at ?? b.created_at) -
        Date.parse(a.updated_at ?? a.created_at)
    );

    return NextResponse.json(charts);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();

    // Every save appends a whole copy, so the last line of an id is the chart as
    // stored. A Mission begins and ends inside such a copy: compare the two and
    // refuse what the contract refuses (rispecs/chart-stewardship.spec.md). No
    // await between this read and the append, so no other save comes between.
    const newest = new Map<string, WheelChart>();
    for (const c of readJsonl<WheelChart>(getChartsFile())) newest.set(c.id, c);
    const stewardship = settleStewardship(newest.get(body.id), body, [...newest.values()].filter((c) => c.id !== body.id));
    if ("refused" in stewardship) {
      const { refused, kind, live_mission } = stewardship;
      return NextResponse.json(
        { error: refused, ...(live_mission ? { live_mission } : {}) },
        { status: kind === "invalid" ? 400 : 409 },
      );
    }

    const chart = {
      id: body.id || crypto.randomUUID(),
      desired_outcome: body.desired_outcome,
      current_reality: body.current_reality,
      direction: body.direction || "east",
      action_steps: body.action_steps ?? [],
      due_date: body.due_date,
      created_at: body.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
      phase: body.phase || "current_reality",
      ceremonies_linked: body.ceremonies_linked ?? [],
      wilson_alignment: body.wilson_alignment,
      cycle_id: body.cycle_id,
      // Chart-level fields the structural tension tools write since 0.23.0
      // (rispecs/delayed-resolution.spec.md). Before, every field outside the
      // list above was dropped here, so in HTTP mode an issue link, a status or
      // a sub-chart's backlink to its parent never reached the store.
      ...(body.github_issue !== undefined ? { github_issue: body.github_issue } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.parent_chart_id !== undefined ? { parent_chart_id: body.parent_chart_id } : {}),
      ...(body.parent_action_step_id !== undefined ? { parent_action_step_id: body.parent_action_step_id } : {}),
      ...(body.level !== undefined ? { level: body.level } : {}),
      ...(body.due_date_history !== undefined ? { due_date_history: body.due_date_history } : {}),
      // steward, co_stewards, mission, mission_history (#206).
      ...stewardship.fields,
    };

    appendJsonl(getChartsFile(), chart);
    return NextResponse.json({ success: true, chart }, { status: 201 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
