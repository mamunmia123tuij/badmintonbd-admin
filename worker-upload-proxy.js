// Cloudflare Worker proxy: browser -> এই Worker -> uploads.github.com
// কারণ: uploads.github.com browser-কে CORS permission দেয় না, static panel থেকে সরাসরি APK upload block হয়।
// Deploy: Cloudflare -> Workers -> badmintonbd-admin worker-এর code-এ এই handler যোগ করো,
// অথবা আলাদা Worker বানিয়ে route দাও। তারপর app.js-এ GH_UPLOAD_PROXY = "https://<worker>/gh-upload" বসাও।
// Token browser থেকে Authorization header-এ আসে, Worker কোথাও save করে না।
const CORS = {
  "Access-Control-Allow-Origin": "https://badmintonbd-admin.badmintonbd.workers.dev",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Accept, Content-Type, X-GitHub-Api-Version",
};
export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/gh-upload") return new Response("Not found", { status: 404, headers: CORS });
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (request.method !== "POST") return new Response("POST only", { status: 405, headers: CORS });
    const releaseId = url.searchParams.get("release_id");
    const name = url.searchParams.get("name");
    if (!/^\d+$/.test(releaseId || "") || !name) return new Response("release_id/name দরকার", { status: 400, headers: CORS });
    const gh = await fetch(
      `https://uploads.github.com/repos/bangla-badmintonbd/3d-badminton-bd/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`,
      {
        method: "POST",
        headers: {
          "Authorization": request.headers.get("Authorization") || "",
          "Accept": "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/vnd.android.package-archive",
        },
        body: request.body,
      }
    );
    return new Response(gh.body, { status: gh.status, headers: { ...CORS, "Content-Type": "application/json" } });
  },
};
