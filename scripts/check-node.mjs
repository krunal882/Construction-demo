import process from "node:process";

if (process.versions.node.split(".")[0] !== "24") {
  process.stderr.write(
    `SiteTrack requires Node.js 24 LTS. This terminal is running Node.js ${process.versions.node}.\n` +
      "Switch to Node.js 24, verify with node --version, then rerun npm run dev. See README.md for Windows setup.\n",
  );
  process.exitCode = 1;
}
