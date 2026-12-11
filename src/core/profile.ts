import { parse } from "yaml";
import { z } from "zod";
import type { Profile } from "./types.js";

const rules = z.object({
  user: z.string().min(1),
  goal: z.string().min(1),
  delegate: z.object({ allowed: z.array(z.string()), owner_only: z.array(z.string()) }),
  mandate: z.object({ duration_min: z.number().int().min(1).max(1440), max_actions: z.number().int().min(1).max(5) }),
  trusted_senders: z.array(z.string().email()),
  sign_off: z.string().min(1),
  purchase: z
    .object({
      merchants: z.array(z.string().min(1)).min(1),
      categories: z.array(z.string().min(1)),
      per_order_max: z.number().int().min(0),
      monthly_max: z.number().int().min(0),
      ship_to: z.string().min(1),
    })
    .optional(),
});

/** 선호 파일은 YAML 머리말(코드가 지키는 규칙)과 본문(사람이 읽고 모델도 읽는 설명)으로 나뉜다. */
export function parseProfile(text: string): Profile {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!match) throw new Error("선호 파일에 --- 머리말이 없습니다");
  const head = rules.parse(parse(match[1] ?? ""));
  return { ...head, prose: (match[2] ?? "").trim() };
}
