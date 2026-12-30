/* Ghép index.html với các file web/static/js, web/static/css thành một trang duy nhất (dùng cho kiểm thử). */
const fs = require("fs"), path = require("path");
module.exports = file => {
  const root = path.dirname(path.resolve(file)), read = u => fs.readFileSync(path.join(root, u), "utf8");
  return fs.readFileSync(file, "utf8")
    .replace(/<script src="\/(static\/js\/[^"]+)"><\/script>/g, (_, u) => "<script>\n" + read(u) + "</script>")
    .replace(/<link rel="stylesheet" href="\/(static\/[^"]+)">/g, (_, u) => "<style>\n" + read(u) + "</style>");
};
if (require.main === module) process.stdout.write(module.exports(process.argv[2] || "web/index.html"));
