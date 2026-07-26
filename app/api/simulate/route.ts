import { NextResponse } from "next/server";
import {
  DEFAULT_CONFIG,
  simulate,
  type SimulationConfig,
} from "@/lib/simulation";

export async function GET() {
  return NextResponse.json(simulate());
}

export async function POST(request: Request) {
  const input = (await request.json()) as Partial<SimulationConfig>;
  const config = Object.fromEntries(
    Object.entries(input).filter(([, value]) => typeof value === "number"),
  );

  return NextResponse.json(
    simulate({
      ...DEFAULT_CONFIG,
      ...config,
    }),
  );
}
