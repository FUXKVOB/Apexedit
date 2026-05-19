import sharp from "sharp"
import fs from "fs"
import path from "path"

const dir = path.resolve("src-tauri/icons")

const svg = Buffer.from(
  `<svg width="256" height="256" viewBox="0 0 256 256" xmlns="http://www.w3.org/2000/svg">
    <rect width="256" height="256" rx="32" fill="#6366f1"/>
    <text x="128" y="160" text-anchor="middle" font-family="sans-serif" font-size="120" font-weight="bold" fill="white">S</text>
  </svg>`,
)

async function main() {
  await sharp(svg).resize(32, 32).png().toFile(path.join(dir, "32x32.png"))
  await sharp(svg).resize(128, 128).png().toFile(path.join(dir, "128x128.png"))
  await sharp(svg).resize(256, 256).png().toFile(path.join(dir, "128x128@2x.png"))
  await sharp(svg).resize(256, 256).png().toFile(path.join(dir, "256x256.png"))
  await sharp(svg).resize(32, 32).toFormat("png").toFile(path.join(dir, "icon.ico"))
  fs.copyFileSync(path.join(dir, "256x256.png"), path.join(dir, "icon.icns"))
  console.log("Icons generated in", dir)
}

main().catch(console.error)
