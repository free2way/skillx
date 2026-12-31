import AppKit
let dest = URL(fileURLWithPath:CommandLine.arguments[1])
for size in [16,32,128,256,512] {
    for scale in [1,2] {
        let px=size*scale
        let bitmap=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:px,pixelsHigh:px,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        NSGraphicsContext.current=NSGraphicsContext(bitmapImageRep:bitmap)
        let c = NSGraphicsContext.current!.cgContext
        c.scaleBy(x:CGFloat(px)/1024,y:CGFloat(px)/1024)
        let base=NSBezierPath(roundedRect:NSRect(x:90,y:90,width:844,height:844),xRadius:199,yRadius:199)
        c.saveGState()
        c.setShadow(offset:CGSize(width:0,height:-20),blur:26,color:NSColor.black.withAlphaComponent(0.25).cgColor)
        NSColor.systemGreen.setFill()
        base.fill()
        c.restoreGState()
        NSGradient(starting:NSColor(srgbRed:0.03,green:0.62,blue:0.45,alpha:1),ending:NSColor(srgbRed:0.01,green:0.29,blue:0.24,alpha:1))!.draw(in:base,angle:-65)
        for flip in [false,true] {
            let path=NSBezierPath()
            for (i,p) in [(6,9),(15,9),(22,20),(15,31),(6,31),(14,20)].enumerated(){
                let v = NSPoint(x:512+CGFloat(p.0-20)*(flip ? -22:22),y:512+CGFloat(p.1-20)*22)
                if i==0 {path.move(to:v)} else {path.line(to:v)}
            }
            path.close()
            (flip ? NSColor.white : NSColor(srgbRed:0.62,green:1,blue:0.81,alpha:1)).setFill()
            path.fill()
        }
        NSGraphicsContext.current=nil
        let file="icon_\(size)x\(size)"+(scale==1 ? "" : "@2x")+".png"
        try! bitmap.representation(using:.png,properties:[:])!.write(to:dest.appendingPathComponent(file))
    }
}
