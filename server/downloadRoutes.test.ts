import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleDownloadRoute } from "./downloadRoutes";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(async () => ({ data: { user: { id: "user-1" } }, error: null })),
  manager: {
    init: vi.fn(async () => {}),
    list: vi.fn(() => []),
    get: vi.fn(() => ({ status: "complete" })),
    issueFileTicket: vi.fn(async () => ({ token: "a".repeat(43), expiresAt: "2099-01-01T00:00:00Z" })),
    fileWithTicket: vi.fn(async () => new Response("file"))
  }
}));

vi.mock("../functions/_lib/supabaseAdmin", () => ({
  createSupabaseAdmin: () => ({ auth: { getUser: mocks.getUser } })
}));
vi.mock("./downloadManager", () => ({ downloadManager: () => mocks.manager }));

const env = { SUPABASE_URL: "https://supabase.test", SUPABASE_SERVICE_ROLE_KEY: "test" };
const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("download routes", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("requires a Supabase session for task metadata", async () => {
    const response = await handleDownloadRoute(new Request("https://dorigumi.test/api/downloads"), env);
    expect(response.status).toBe(401);
    expect(mocks.manager.list).not.toHaveBeenCalled();
  });

  it("issues a resumable link and forwards repeated GET/HEAD and validators", async () => {
    const ticketResponse = await handleDownloadRoute(new Request(`https://dorigumi.test/api/downloads/${id}/ticket`, {
      method: "POST", headers: { authorization: "Bearer session" }
    }), env);
    expect(ticketResponse.status).toBe(200);
    expect(mocks.manager.issueFileTicket).toHaveBeenCalledWith("user-1", id);
    const { data } = await ticketResponse.json() as { data: { url: string } };
    const fileUrl = new URL(data.url, "https://dorigumi.test");
    const fileResponse = await handleDownloadRoute(new Request(fileUrl), env);
    expect(fileResponse.status).toBe(200);
    expect(await fileResponse.text()).toBe("file");
    expect(mocks.manager.fileWithTicket).toHaveBeenCalledWith(id, "a".repeat(43), null, { head: false, ifRange: null });
    expect((await handleDownloadRoute(new Request(fileUrl, { method: "HEAD" }), env)).status).toBe(200);
    expect(mocks.manager.fileWithTicket).toHaveBeenLastCalledWith(id, "a".repeat(43), null, { head: true, ifRange: null });
    expect((await handleDownloadRoute(new Request(fileUrl, { headers: { range: "bytes=128-", "if-range": '"stable"' } }), env)).status).toBe(200);
    expect(mocks.manager.fileWithTicket).toHaveBeenLastCalledWith(id, "a".repeat(43), "bytes=128-", { head: false, ifRange: '"stable"' });
  });
});
