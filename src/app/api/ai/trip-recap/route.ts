import { GoogleGenAI } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getGeminiCandidateModels } from '@/lib/ai/gemini';
import { guardAuthenticatedAiRoute } from '@/lib/security/apiGuard';
import { requireJsonContentType } from '@/lib/security/requestGuards';

const RecapInputSchema = z.object({
  tripId: z.string().min(1),
  tripName: z.string().min(1).max(100),
  routeSummary: z.string().max(300),
  totalSpendFormatted: z.string().max(40),
  topCategory: z.string().max(40),
  topPayer: z.string().max(60),
  transfersCount: z.number().int().min(0).max(200),
  transfersSaved: z.number().int().min(0).max(200),
  lateJoinerNotes: z.array(z.string().max(120)).max(10),
});

function buildDeterministicRecap(input: z.infer<typeof RecapInputSchema>): string {
  const lines = [
    `*${input.tripName} — TripSplit Recap*`,
    `Route: ${input.routeSummary}`,
    `Total Group Spend: ${input.totalSpendFormatted} (Top category: ${input.topCategory})`,
    `MVP Payer: ${input.topPayer}`,
    input.transfersSaved > 0
      ? `Smart Settlement: Collapsed ${input.transfersCount + input.transfersSaved} debts into just ${input.transfersCount} transfer(s) (${input.transfersSaved} saved!).`
      : `Smart Settlement: ${input.transfersCount} minimal transfer(s).`,
  ];
  if (input.lateJoinerNotes.length > 0) {
    lines.push(`Fairness Shield: ${input.lateJoinerNotes.join('; ')}`);
  }
  return lines.join('\n');
}

export async function POST(req: NextRequest) {
  const ctErr = requireJsonContentType(req);
  if (ctErr) return ctErr;
  try {
    const raw = await req.json();
    const parsed = RecapInputSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid recap metrics payload.' }, { status: 400 });
    }

    const guard = await guardAuthenticatedAiRoute({
      req,
      tripId: parsed.data.tripId,
      bucketPrefix: 'trip_recap',
      maxRequests: 15,
      windowSeconds: 900,
    });
    if (!guard.ok) return guard.response;

    const fallback = buildDeterministicRecap(parsed.data);
    const apiKey = process.env.GEMINI_API_KEY;

    if (apiKey) {
      const ai = new GoogleGenAI({ apiKey });
      for (const model of getGeminiCandidateModels()) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: `Write a crisp, friendly 4-5 line WhatsApp trip recap message using ONLY these pre-computed facts (do not invent or recalculate any numbers):
Trip: ${parsed.data.tripName}
Route: ${parsed.data.routeSummary}
Total Spend: ${parsed.data.totalSpendFormatted}
Top Category: ${parsed.data.topCategory}
Top Payer: ${parsed.data.topPayer}
Minimized Transfers: ${parsed.data.transfersCount} (saved ${parsed.data.transfersSaved} via Exact DP)
Fairness notes: ${parsed.data.lateJoinerNotes.join('; ') || 'None'}`,
          });
          const text = response.text?.trim();
          if (text) {
            return NextResponse.json({ recap: text.slice(0, 1200), source: 'ai' });
          }
        } catch {
          // Try next model or deterministic fallback
        }
      }
    }

    return NextResponse.json({ recap: fallback, source: 'template' });
  } catch {
    return NextResponse.json({ error: 'Unable to generate recap.' }, { status: 400 });
  }
}
