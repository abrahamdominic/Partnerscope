import { syncCatalog } from "../lib/services/sync";

async function main() {
  const report = await syncCatalog();
  console.log(JSON.stringify(report, null, 2));
  if (report.results.some((r) => r.status === "failed")) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
