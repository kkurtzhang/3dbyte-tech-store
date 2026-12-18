const path = require("node:path");
module.exports = {
 testDir:__dirname, testMatch:"filament-bulk.spec.cjs", workers:1, fullyParallel:false,
 outputDir:process.env.THREEDBYTE_ARTIFACTS_DIR ? path.join(process.env.THREEDBYTE_ARTIFACTS_DIR,"browser-tests") : path.join(__dirname,"test-results/filament-bulk"),
 use:{baseURL:"http://127.0.0.1:5202",viewport:{width:1280,height:1000},screenshot:"only-on-failure",launchOptions:process.env.PLAYWRIGHT_CHROMIUM_PATH ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH} : {}},
 webServer:{command:"./node_modules/.bin/vite --config integration-tests/admin/filament-bulk-fixture/vite.config.cjs",cwd:path.resolve(__dirname,"../.."),url:"http://127.0.0.1:5202",reuseExistingServer:false},
};
