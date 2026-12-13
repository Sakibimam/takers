export const dynamic = "force-static";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "content-type": "application/json" };
export function GET() {
  return new Response(JSON.stringify({ rules: [{ pathPattern: "/b/*", apiPath: "/api/actions/b/*" }, { pathPattern: "/api/actions/**", apiPath: "/api/actions/**" }] }), { headers: CORS });
}
export function OPTIONS() { return new Response(null, { status: 204, headers: CORS }); }
