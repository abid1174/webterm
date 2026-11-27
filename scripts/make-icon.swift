// Draws the app icon: a dark rounded square with a prompt "›", the Bangla
// letter "অ" and a cursor. Usage: swift scripts/make-icon.swift out.png
import AppKit

let size: CGFloat = 1024
let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon.png"

let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: Int(size), pixelsHigh: Int(size),
    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)

func color(_ hex: Int, _ alpha: CGFloat = 1) -> NSColor {
    NSColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255,
            blue: CGFloat(hex & 0xff) / 255, alpha: alpha)
}

// macOS icon grid: the shape is 824pt inside a 1024pt canvas.
let inset: CGFloat = 100
let rect = NSRect(x: inset, y: inset, width: size - 2 * inset, height: size - 2 * inset)
let shape = NSBezierPath(roundedRect: rect, xRadius: 185, yRadius: 185)

// Soft drop shadow, then the body.
NSGraphicsContext.saveGraphicsState()
let shadow = NSShadow()
shadow.shadowColor = color(0x000000, 0.45)
shadow.shadowBlurRadius = 28
shadow.shadowOffset = NSSize(width: 0, height: -12)
shadow.set()
color(0x16161e).setFill()
shape.fill()
NSGraphicsContext.restoreGraphicsState()

NSGradient(starting: color(0x24283b), ending: color(0x13131a))!.draw(in: shape, angle: -90)
color(0xffffff, 0.08).setStroke()
shape.lineWidth = 4
shape.stroke()

func draw(_ text: String, font: NSFont, color c: NSColor, at point: NSPoint) {
    NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: c]).draw(at: point)
}

let accent = color(0x7aa2f7)
let mono = NSFont.monospacedSystemFont(ofSize: 380, weight: .bold)
draw("›", font: mono, color: accent, at: NSPoint(x: 140, y: 335))

let bangla = NSFont(name: "KohinoorBangla-Semibold", size: 470)
    ?? NSFont(name: "Bangla Sangam MN", size: 470)
    ?? NSFont.systemFont(ofSize: 470)
draw("অ", font: bangla, color: color(0xc0caf5), at: NSPoint(x: 360, y: 215))

// Cursor bar under the letter.
accent.setFill()
NSBezierPath(roundedRect: NSRect(x: 405, y: 250, width: 300, height: 34), xRadius: 17, yRadius: 17).fill()

NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
print("wrote \(out)")
