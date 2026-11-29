import { analyzeReport } from "./report.js";

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ report: analyzeReport(data) });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
