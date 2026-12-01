import { NextRequest, NextResponse } from "next/server.js";

export async function POST(req: NextRequest): Promise<NextResponse> {
  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) {
    return NextResponse.json(
      { error: "GROQ_API_KEY is not configured" },
      { status: 500 }
    );
  }

  let body: { transcript?: string };
  try {
    body = (await req.json()) as { transcript?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const transcript = (body.transcript ?? "").trim();
  if (!transcript) {
    return NextResponse.json({ error: "transcript is required" }, { status: 400 });
  }

  const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${groqKey}`,
    },
    body: JSON.stringify({
      model: "llama-3.1-8b-instant",
      messages: [
        {
          role: "system",
          content: "Extract approval intent as JSON: {\"decision\": \"approve\" | \"reject\", \"workflowId\": string}.",
        },
        { role: "user", content: transcript },
      ],
    }),
  });

  if (!resp.ok) {
    return NextResponse.json(
      { error: `Groq API failed with status ${resp.status}` },
      { status: 502 }
    );
  }

  const data = await resp.json();
  return NextResponse.json({ status: "ok", data });
}
