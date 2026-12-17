// stdio entry: TITLO_API_URL=https://titlo.16-61-50-207.sslip.io/api/v1 [TITLO_TOKEN=…] tsx src/stdio.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildServer } from "./server";
await buildServer(process.env.TITLO_TOKEN || undefined).connect(new StdioServerTransport());
