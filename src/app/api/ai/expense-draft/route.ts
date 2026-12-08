import { GoogleGenAI, Type } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getGeminiCandidateModels } from '@/lib/ai/gemini';
import { guardAuthenticatedAiRoute } from '@/lib/security/apiGuard';
import { requireJsonContentType } from '@/lib/security/requestGuards';

const DraftSchema = z.object({
  title: z.string(),
  amount: z.string(),
  category: z.enum(['stay', 'food', 'transport', 'activities', 'shopping', 'other']),
  payerHint: z.string().nullable(),
});

function deterministicParseDraft(prompt: string, memberNames: string[]) {
  const lower = prompt.toLowerCase();
  const amountMatch = prompt.match(/(\d+(?:[.,]\d{1,2})?)/);
  const amount = amountMatch ? amountMatch[1].replace(',', '') : '';

  let category: z.infer<typeof DraftSchema>['category'] = 'other';
  if (/(hotel|stay|room|hostel|resort|villa|airbnb)/.test(lower)) category = 'stay';
  else if (/(dinner|lunch|breakfast|food|tea|chai|coffee|snack|thali|meal|cafe)/.test(lower))
    category = 'food';
  else if (/(cab|taxi|auto|bus|train|flight|scooter|bike|petrol|fuel|uber|ola)/.test(lower))
    category = 'transport';
  else if (/(ticket|safari|fort|museum|entry|boat|activity|ropeway)/.test(lower))
    category = 'activities';
  else if (/(shop|market|souvenir|gift|clothes)/.test(lower)) category = 'shopping';

  const payerHint =
    memberNames.find((name) => lower.includes(name.toLowerCase())) ?? null;

  let cleanedTitle = prompt
    .replace(/\bpaid\b/gi, '')
    .replace(/\bfor\b/gi, '')
    .replace(/(?:rs\.?|inr|₹)?\s*\d+(?:[.,]\d{1,2})?/gi, '');

  if (payerHint) {
    cleanedTitle = cleanedTitle.replace(new RegExp(`\\b${payerHint}\\b`, 'gi'), '');
  }
  cleanedTitle = cleanedTitle.replace(/\s+/g, ' ').trim();

  return {
    title: cleanedTitle ? cleanedTitle.slice(0, 60) : 'Group Expense',
    amount,
    category,
    payerHint,
  };
}

export async function POST(req: NextRequest) {
  const ctErr = requireJsonContentType(req);
  if (ctErr) return ctErr;
  try {
    const body = (await req.json()) as {
      text?: string;
      tripId?: string;
      memberNames?: string[];
    };
    const text = (body.text ?? '').trim().slice(0, 220);
    const memberNames = Array.isArray(body.memberNames)
      ? body.memberNames.slice(0, 20)
      : [];

    if (!text) {
      return NextResponse.json({ error: 'Input text required' }, { status: 400 });
    }

    const guard = await guardAuthenticatedAiRoute({
      req,
      tripId: body.tripId?.trim() || null,
      bucketPrefix: 'expense_draft',
      maxRequests: 25,
      windowSeconds: 900,
    });
    if (!guard.ok) return guard.response;

    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) {
      const ai = new GoogleGenAI({ apiKey });
      for (const model of getGeminiCandidateModels()) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: `Extract an editable expense draft from: "${text}". Candidate first names: ${memberNames.join(', ')}. Do NOT compute splits; only extract title, numeric amount string, category, and optional payerHint.`,
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  amount: { type: Type.STRING },
                  category: {
                    type: Type.STRING,
                    enum: ['stay', 'food', 'transport', 'activities', 'shopping', 'other'],
                  },
                  payerHint: { type: Type.STRING, nullable: true },
                },
                required: ['title', 'amount', 'category', 'payerHint'],
              },
            },
          });

          if (response.text) {
            const parsed = DraftSchema.safeParse(JSON.parse(response.text));
            if (parsed.success) {
              return NextResponse.json({ ...parsed.data, source: 'ai' });
            }
          }
        } catch {
          // Try next model or deterministic fallback
        }
      }
    }

    return NextResponse.json({
      ...deterministicParseDraft(text, memberNames),
      source: 'deterministic',
    });
  } catch {
    return NextResponse.json({
      title: 'Group Expense',
      amount: '',
      category: 'other',
      payerHint: null,
      source: 'deterministic',
    });
  }
}
