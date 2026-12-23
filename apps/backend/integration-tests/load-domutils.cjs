const { dirname } = require("node:path");

// Jest 30.2 cannot require ESM synchronously with VM modules enabled.
// Use a .cjs setup file so SWC leaves import() intact. Expose the actual
// namespace to htmlparser2 without replacing any of its DOM functions.
module.exports = async () => {
  let entry = require.resolve("@react-email/render");
  for (const dependency of ["html-to-text", "htmlparser2", "domutils"]) {
    entry = require.resolve(dependency, { paths: [dirname(entry)] });
  }
  const domutils = await import(entry);
  jest.doMock(entry, () => domutils);
};
