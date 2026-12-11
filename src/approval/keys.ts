// 사용자(위임하는 사람) 키와 에이전트 키. 사용자 개인 키는 승인 처리 쪽만 쓰고 모델에게는 보이지 않는다.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ISSUER_PREFIX, thumbprint } from "@task-mandate/core";

export interface KeyPair {
  priv: JsonWebKey;
  pub: JsonWebKey;
}

export interface Principal extends KeyPair {
  /** 창구가 믿는 발급자 값. 학교에 등록한 학생 본인 키에 해당한다. */
  iss: string;
}

async function generate(): Promise<KeyPair> {
  const kp = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  return { priv: await crypto.subtle.exportKey("jwk", kp.privateKey), pub: await crypto.subtle.exportKey("jwk", kp.publicKey) };
}

export async function issuerOf(pub: JsonWebKey): Promise<string> {
  return `${ISSUER_PREFIX}${await thumbprint(pub)}`;
}

export async function loadOrCreatePrincipal(stateDir: string): Promise<Principal> {
  const file = join(stateDir, "principal.jwk.json");
  let pair: KeyPair;
  if (existsSync(file)) {
    pair = JSON.parse(readFileSync(file, "utf8")) as KeyPair;
  } else {
    mkdirSync(stateDir, { recursive: true });
    pair = await generate();
    writeFileSync(file, JSON.stringify(pair), { mode: 0o600 });
    chmodSync(file, 0o600);
  }
  return { ...pair, iss: await issuerOf(pair.pub) };
}

export function newAgentKey(): Promise<KeyPair> {
  return generate();
}
