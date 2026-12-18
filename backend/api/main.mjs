// The site api's entry on Lambda Web Functions (throwing-wood-web-api): an ordinary Node
// HTTP server on AWS_LAMBDA_HTTP_ENDPOINT, answering with the same api as the Lambda
// function (handler.mjs `apiFromEnv`, the same environment: API_ROUTES site, the origin
// gate, the day caps). The api is built, and its keys' first reads started, while the
// environment starts, before its first request. tools/api-bundle.mjs packages it.
import { createServer } from "node:http";
import { apiFromEnv } from "./handler.mjs";
import { endpointOf, webHandler } from "./web.mjs";
import { errorLine, logLine } from "../log.mjs";

const serve = webHandler(apiFromEnv(process.env));
const endpoint = process.env.AWS_LAMBDA_HTTP_ENDPOINT || "127.0.0.1:8798";
const { host, port } = endpointOf(endpoint);
// a request must arrive whole within the function's 30 seconds
const server = createServer({ requestTimeout: 30_000 }, serve);
server.keepAliveTimeout = 65_000;
server.listen(port, host, () => logLine({ event: "listening" }));

const stop = () => {
  server.close(() => process.exit(0));
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 5_000).unref();
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
// The last word on an error nothing caught: its error line, rather than Node's text on
// stderr. A promise nobody waited on is logged and the server goes on; an exception
// thrown past every handler leaves the process in a state nobody knows, so it ends
// (Lambda starts another environment).
process.on("unhandledRejection", (reason) =>
  logLine(errorLine("unhandled rejection", reason)),
);
process.on("uncaughtException", (error) => {
  logLine(errorLine("uncaught exception", error));
  process.exit(1);
});
