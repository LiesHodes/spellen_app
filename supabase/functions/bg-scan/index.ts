// Leest dobbelstenen en piratenkaart van een foto met Claude.
// De foto wordt niet opgeslagen. De API-sleutel blijft op de server.
//
// Secrets: ANTHROPIC_API_KEY (verplicht), SCAN_MODEL, SCAN_GROUP_LIMIT, SCAN_TOTAL_LIMIT.
import Anthropic from "@anthropic-ai/sdk";

const SYMBOLS = ["coin", "diamond", "saber", "monkey", "parrot", "skull"];
const CARDS: Record<string, string> = {
  chest: "Schateiland / Treasure Island: a treasure chest or island",
  pirate: "Piraat / Pirate: portrait of a pirate captain (doubles points)",
  guardian: "Waarzegster / Sorceress / Guardian: a woman, may show a skull being re-rolled",
  animals: "Dieren / Animals: a monkey and a parrot together",
  coin: "Gouden munt / Gold coin: one large coin",
  diamond: "Diamant / Diamond: one large gem",
  skull1: "Doodskop: exactly ONE skull",
  skull2: "Doodskoppen: exactly TWO skulls",
  ship2: "Piratenschip / Sea battle requiring 2 sabers (bonus 300)",
  ship3: "Piratenschip / Sea battle requiring 3 sabers (bonus 500)",
  ship4: "Piratenschip / Sea battle requiring 4 sabers (bonus 1000)",
  shipwreck: "Schipbreuk / Schiffbruch / Storm: a wrecked ship or storm",
  peace: "Vrede / Frieden / Peace: white flag, dove or truce",
  zombie: "Zombie-aanval / Zombie Angriff: zombies or undead pirates",
};

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const limit = (name: string, fallback: number) => Number(Deno.env.get(name)) || fallback;

async function claimScan(code: string): Promise<string> {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/bg_claim_scan`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      p_code: code,
      p_group_limit: limit("SCAN_GROUP_LIMIT", 200),
      p_total_limit: limit("SCAN_TOTAL_LIMIT", 300),
    }),
  });
  if (!res.ok) throw new Error(`bg_claim_scan: ${res.status}`);
  return await res.json();
}

function count(list: unknown): Record<string, number> {
  const out = Object.fromEntries(SYMBOLS.map((s) => [s, 0]));
  if (Array.isArray(list)) for (const s of list) if (s in out) out[s]++;
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "method" });
  try {
    const body = await req.json().catch(() => null);
    const { code, image, cards } = body ?? {};
    if (typeof code !== "string" || typeof image !== "string" || image.length > 4_000_000 || !/^[A-Za-z0-9+/=]+$/.test(image)) {
      return reply(400, { error: "invalid" });
    }
    if (!Deno.env.get("ANTHROPIC_API_KEY")) return reply(503, { error: "not_configured" });
    const allowed = Object.keys(CARDS).filter((c) => !Array.isArray(cards) || cards.includes(c));

    const claim = await claimScan(code);
    if (claim === "unknown_code") return reply(403, { error: "unknown_code" });
    if (claim !== "ok") return reply(429, { error: "limit" });

    const model = Deno.env.get("SCAN_MODEL") || "claude-opus-5-6";
    const client = new Anthropic({ timeout: 45_000, maxRetries: 1 });
    const response = await client.beta.messages.create({
      model,
      max_tokens: 8000,
      // Weigert het model onverwacht, dan neemt een ander model het over (niet bij Haiku).
      ...(model.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
      output_config: {
        effort: "low",
        format: {
          type: "json_schema",
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["card", "dice", "dice_on_card", "uncertain"],
            properties: {
              card: { anyOf: [{ type: "string", enum: allowed }, { type: "null" }] },
              dice: { type: "array", items: { type: "string", enum: SYMBOLS } },
              dice_on_card: { type: "array", items: { type: "string", enum: SYMBOLS } },
              uncertain: { type: "boolean" },
            },
          },
        },
      },
      system:
        `You read photos of the dice game "1000 Bommen & Granaten" (Piraten Kapern). ` +
        `There are 8 dice. Report only the face pointing UP on each die, never the visible sides.\n` +
        `Faces: coin (round gold coin), diamond (cut gem), saber (crossed swords), monkey, parrot, skull.\n` +
        `There is one face-up pirate card. Possible cards:\n` +
        allowed.map((c) => `- ${c}: ${CARDS[c]}`).join("\n") +
        `\nIgnore the draw pile, box, score sheets and reference cards. ` +
        `"dice" lists every die once, including dice lying on the pirate card. ` +
        `"dice_on_card" lists only the dice lying on top of the pirate card. ` +
        `Symbols printed on the card are not dice. If no card is visible, "card" is null. ` +
        `Never guess dice you cannot see: list fewer than 8 instead. ` +
        `Set "uncertain" to true if any die or the card is hard to read.`,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
          { type: "text", text: "Read the dice and the pirate card." },
        ],
      }],
    });
    if (response.stop_reason !== "end_turn") {
      console.error("scan stopped:", response.stop_reason);
      return reply(502, { error: "unreadable" });
    }
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const out = JSON.parse(text);
    return reply(200, {
      card: allowed.includes(out.card) ? out.card : null,
      dice: count(out.dice),
      saved: count(out.dice_on_card),
      uncertain: out.uncertain === true,
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) {
      console.error("ANTHROPIC_API_KEY geweigerd");
      return reply(503, { error: "not_configured" });
    }
    if (e instanceof Anthropic.RateLimitError) return reply(429, { error: "busy" });
    console.error("scan failed:", e instanceof Error ? e.message : e);
    return reply(502, { error: "failed" });
  }
});
