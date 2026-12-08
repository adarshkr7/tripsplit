import { GoogleGenAI, Type } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getGeminiCandidateModels } from '@/lib/ai/gemini';
import {
  getStaticStopGuide,
  normalizeCityKey,
  type StopGuideData,
} from '@/lib/ai/staticGuides';
import { guardAuthenticatedAiRoute } from '@/lib/security/apiGuard';
import { requireJsonContentType } from '@/lib/security/requestGuards';

const GuideSchema = z.object({
  city: z.string(),
  placesToVisit: z
    .array(z.object({ name: z.string(), highlight: z.string() }))
    .min(1)
    .max(5),
  localFood: z
    .array(z.object({ dish: z.string(), whereToTry: z.string() }))
    .min(1)
    .max(5),
  travelTip: z.string(),
});

// Candidate Gemini models resolved via getGeminiCandidateModels()

export async function POST(req: NextRequest) {
  const ctErr = requireJsonContentType(req);
  if (ctErr) return ctErr;
  try {
    const { cityName, tripId } = (await req.json()) as {
      cityName?: string;
      tripId?: string;
    };
    const cleanCity = (cityName ?? '').trim().slice(0, 80);
    if (!cleanCity) {
      return NextResponse.json({ error: 'City name required' }, { status: 400 });
    }

    const guard = await guardAuthenticatedAiRoute({
      req,
      tripId: tripId?.trim() || null,
      bucketPrefix: 'stop_guide',
      maxRequests: 30,
      windowSeconds: 900,
    });
    if (!guard.ok) return guard.response;

    const cityKey = normalizeCityKey(cleanCity);
    const { supabase } = guard;

    // 1. Check global Supabase city cache first
    const { data: cached } = await supabase
      .from('stop_ai_guides')
      .select('guide_json')
      .eq('city_key', cityKey)
      .maybeSingle();

    if (cached?.guide_json) {
      const parsed = GuideSchema.safeParse(cached.guide_json);
      if (parsed.success) {
        return NextResponse.json({
          ...parsed.data,
          source: 'cache',
        } satisfies StopGuideData);
      }
    }

    // 2. Call Gemini API server-side if configured (only public city name sent, never PII)
    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) {
      const ai = new GoogleGenAI({ apiKey });

      for (const model of getGeminiCandidateModels()) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: `Give practical group-trip travel suggestions for "${cleanCity}" with 3 places to visit, 2-3 local dishes to try, and 1 concise logistics tip.`,
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  city: { type: Type.STRING },
                  placesToVisit: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        highlight: { type: Type.STRING },
                      },
                      required: ['name', 'highlight'],
                    },
                  },
                  localFood: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        dish: { type: Type.STRING },
                        whereToTry: { type: Type.STRING },
                      },
                      required: ['dish', 'whereToTry'],
                    },
                  },
                  travelTip: { type: Type.STRING },
                },
                required: ['city', 'placesToVisit', 'localFood', 'travelTip'],
              },
            },
          });

          const text = response.text;
          if (text) {
            const parsed = GuideSchema.safeParse(JSON.parse(text));
            if (parsed.success) {
              await supabase.from('stop_ai_guides').upsert({
                city_key: cityKey,
                guide_json: parsed.data,
                model_used: model,
              });
              return NextResponse.json({
                ...parsed.data,
                source: 'ai',
              } satisfies StopGuideData);
            }
          }
        } catch {
          // Try next non-deprecated Flash-Lite model or fall back cleanly
        }
      }
    }

    // 3. Curated static fallback (zero API failures)
    return NextResponse.json(getStaticStopGuide(cleanCity));
  } catch {
    return NextResponse.json(getStaticStopGuide('India'));
  }
}
