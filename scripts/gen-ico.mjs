import sharp from "sharp"
import fs from "fs"

// Generate a proper .ico file (PNG-based, works with Windows RC)
// ICO format: header + directory entry + PNG data
async function main() {
  const dir = "src-tauri/icons"

  // Generate 32x32 PNG data
  const png32 = await sharp({
    create: {
      width: 32,
      height: 32,
      channels: 4,
      background: { r: 99, g: 102, b: 241, alpha: 1 },
    },
  })
    .composite([
      {
        input: Buffer.from(
          `<svg width="32" height="32">
            <rect width="32" height="32" rx="4" fill="#6366f1"/>
            <text x="16" y="22" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="bold" fill="white">S</text>
          </svg>`,
        ),
      },
    ])
    .png()
    .toBuffer()

  // ICO header
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: ICO
  header.writeUInt16LE(1, 4) // count: 1

  // Directory entry (16 bytes)
  const entry = Buffer.alloc(16)
  entry.writeUInt8(32, 0) // width
  entry.writeUInt8(32, 1) // height
  entry.writeUInt8(0, 2) // colors
  entry.writeUInt8(0, 3) // reserved
  entry.writeUInt16LE(1, 4) // planes
  entry.writeUInt16LE(32, 6) // bpp
  entry.writeUInt32LE(png32.length, 8) // size
  entry.writeUInt32LE(22, 12) // offset (header 6 + entry 16 = 22)

  // Combine
  const ico = Buffer.concat([header, entry, png32])
  fs.writeFileSync(`${dir}/icon.ico`, ico)
  console.log(`icon.ico generated: ${ico.length} bytes`)
}

main().catch(console.error)
