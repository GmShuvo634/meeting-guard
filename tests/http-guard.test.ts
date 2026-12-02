import { describe, expect, it } from "vitest";
import { isSameOriginRequest } from "@/lib/http/guard";

function request(headers: Record<string, string>, url = "http://localhost:3000/api/j/token/verify") {
  return new Request(url, { method: "POST", headers });
}

describe("isSameOriginRequest", () => {
  it("accepts a same-origin browser form post", () => {
    expect(isSameOriginRequest(request({ origin: "http://localhost:3000", "sec-fetch-site": "same-origin" }))).toBe(true);
  });

  it("treats localhost and 127.0.0.1 as equivalent outside production", () => {
    expect(isSameOriginRequest(request({ origin: "http://127.0.0.1:3000" }))).toBe(true);
  });

  it("rejects a cross-site request even when the origin header is absent", () => {
    expect(isSameOriginRequest(request({ "sec-fetch-site": "cross-site" }))).toBe(false);
  });

  it("rejects a foreign origin", () => {
    expect(isSameOriginRequest(request({ origin: "https://evil.example" }))).toBe(false);
    expect(isSameOriginRequest(request({ origin: "null" }))).toBe(false);
  });

  it("allows non-browser clients that send neither header", () => {
    expect(isSameOriginRequest(request({}))).toBe(true);
  });
});
