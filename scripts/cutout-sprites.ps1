param(
  [Parameter(Mandatory = $true)][string]$Src,
  [Parameter(Mandatory = $true)][string]$Dst,
  [int]$MaxSize = 320,
  [ValidateSet('green', 'magenta')][string]$Key = 'green'
)

Add-Type -AssemblyName System.Drawing

$code = @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class ChromaKeyCutterV4 {
  public static void Cut(string srcPath, string dstPath, int maxSize, bool isMagenta) {
    using (Bitmap orig = new Bitmap(srcPath))
    using (Bitmap bmp = new Bitmap(orig.Width, orig.Height, PixelFormat.Format32bppArgb)) {
      using (Graphics g0 = Graphics.FromImage(bmp)) {
        g0.DrawImage(orig, 0, 0, orig.Width, orig.Height);
      }

      int w = bmp.Width;
      int h = bmp.Height;
      Rectangle rect = new Rectangle(0, 0, w, h);
      BitmapData data = bmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
      int bytes = Math.Abs(data.Stride) * h;
      byte[] buf = new byte[bytes];
      Marshal.Copy(data.Scan0, buf, 0, bytes);

      int minX = w, minY = h, maxX = 0, maxY = 0;

      for (int y = 0; y < h; y++) {
        int row = y * data.Stride;
        for (int x = 0; x < w; x++) {
          int idx = row + x * 4;
          byte b = buf[idx];
          byte g = buf[idx + 1];
          byte r = buf[idx + 2];

          if (!isMagenta) {
            int maxRB = Math.Max(r, b);
            int excess = g - maxRB;
            if (g > 105 && excess > 48) {
              buf[idx] = 0; buf[idx + 1] = 0; buf[idx + 2] = 0; buf[idx + 3] = 0;
            } else if (g > 85 && excess > 16) {
              float t = Math.Min(1f, Math.Max(0f, (excess - 16f) / 32f));
              byte alpha = (byte)(255f * (1f - t));
              buf[idx + 1] = (byte)Math.Min((int)g, maxRB);
              buf[idx + 3] = alpha;
              if (alpha > 20) {
                if (x < minX) minX = x; if (y < minY) minY = y;
                if (x > maxX) maxX = x; if (y > maxY) maxY = y;
              }
            } else {
              if (excess > 6 && g > 70) buf[idx + 1] = (byte)Math.Min((int)g, maxRB + 4);
              buf[idx + 3] = 255;
              if (x < minX) minX = x; if (y < minY) minY = y;
              if (x > maxX) maxX = x; if (y > maxY) maxY = y;
            }
          } else {
            int minRB = Math.Min(r, b);
            int excess = minRB - g;
            if (minRB > 120 && excess > 55) {
              buf[idx] = 0; buf[idx + 1] = 0; buf[idx + 2] = 0; buf[idx + 3] = 0;
            } else if (minRB > 95 && excess > 20) {
              float t = Math.Min(1f, Math.Max(0f, (excess - 20f) / 35f));
              byte alpha = (byte)(255f * (1f - t));
              buf[idx] = (byte)Math.Min((int)b, (int)g + 12);
              buf[idx + 2] = (byte)Math.Min((int)r, (int)g + 12);
              buf[idx + 3] = alpha;
              if (alpha > 20) {
                if (x < minX) minX = x; if (y < minY) minY = y;
                if (x > maxX) maxX = x; if (y > maxY) maxY = y;
              }
            } else {
              buf[idx + 3] = 255;
              if (x < minX) minX = x; if (y < minY) minY = y;
              if (x > maxX) maxX = x; if (y > maxY) maxY = y;
            }
          }
        }
      }

      Marshal.Copy(buf, 0, data.Scan0, bytes);
      bmp.UnlockBits(data);

      if (maxX <= minX || maxY <= minY) {
        minX = 0; minY = 0; maxX = w - 1; maxY = h - 1;
      }

      int pad = 6;
      minX = Math.Max(0, minX - pad);
      minY = Math.Max(0, minY - pad);
      maxX = Math.Min(w - 1, maxX + pad);
      maxY = Math.Min(h - 1, maxY + pad);
      int cw = maxX - minX + 1;
      int ch = maxY - minY + 1;
      int sq = Math.Max(cw, ch);
      int dstW = Math.Min(maxSize, sq);
      int dstH = dstW;
      float scale = (float)dstW / sq;
      int drawW = Math.Max(1, (int)Math.Round(cw * scale));
      int drawH = Math.Max(1, (int)Math.Round(ch * scale));
      int offX = (dstW - drawW) / 2;
      int offY = (dstH - drawH) / 2;

      using (Bitmap outBmp = new Bitmap(dstW, dstH, PixelFormat.Format32bppArgb)) {
        using (Graphics g = Graphics.FromImage(outBmp)) {
          g.Clear(Color.Transparent);
          g.InterpolationMode = InterpolationMode.HighQualityBicubic;
          g.SmoothingMode = SmoothingMode.HighQuality;
          g.PixelOffsetMode = PixelOffsetMode.HighQuality;
          g.DrawImage(bmp, new Rectangle(offX, offY, drawW, drawH), new Rectangle(minX, minY, cw, ch), GraphicsUnit.Pixel);
        }
        outBmp.Save(dstPath, ImageFormat.Png);
      }
    }
  }
}
"@

Add-Type -TypeDefinition $code -ReferencedAssemblies System.Drawing
[ChromaKeyCutterV4]::Cut($Src, $Dst, $MaxSize, ($Key -eq 'magenta'))
Write-Host "Cutout saved ($Key): $Dst"
