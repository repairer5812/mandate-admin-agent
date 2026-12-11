// LangSmith 연결은 선택이다. LANGSMITH_TRACING=true와 키가 있으면 LangGraph가 실행을 자동으로 올리고,
// 여기서는 로컬 추적 파일에 그 실행 번호와 주소만 적는다.
import { Client } from "langsmith";

export function langsmithEnabled(): boolean {
  return process.env.LANGSMITH_TRACING === "true" && Boolean(process.env.LANGSMITH_API_KEY);
}

export async function langsmithInfo(runId: string): Promise<{ project: string; run_id: string; url?: string } | undefined> {
  if (!langsmithEnabled()) return undefined;
  const project = process.env.LANGSMITH_PROJECT ?? "default";
  try {
    const url = await new Client().getRunUrl({ runId, projectOpts: { projectName: project } });
    return { project, run_id: runId, url };
  } catch {
    return { project, run_id: runId };
  }
}
