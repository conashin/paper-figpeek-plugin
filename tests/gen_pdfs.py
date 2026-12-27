"""Generates the test PDFs (textbook, two-column paper, Chinese) into tests/out/.

zh.pdf needs an embeddable CJK TrueType font: set CJK_FONT, or install
WenQuanYi Zen Hei (Debian/Ubuntu: fonts-wqy-zenhei). It is skipped otherwise.
"""
import os, random
os.chdir(os.path.dirname(os.path.abspath(__file__)))
os.makedirs("out", exist_ok=True)
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
CJK_FONT = os.environ.get('CJK_FONT', '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc')
W, H = letter
random.seed(1)
LOREM = ("the heat equation describes how temperature evolves over time in a solid medium and we use it to derive "
         "steady state conditions for walls composed of several layers with different conductivities so that the "
         "overall resistance can be computed by summing the individual layer resistances in series ").split()

def para(c, x, y, width, nwords, font="Times-Roman", size=10.5, lead=13, inject=None):
    """Writes justified-ish lines; inject = {word_index: text} inserted in the word stream."""
    words = []
    for i in range(nwords):
        if inject and i in inject: words += inject[i].split(" ")
        words.append(random.choice(LOREM))
    line = ""
    c.setFont(font, size)
    for w in words:
        t = (line + " " + w).strip()
        if c.stringWidth(t, font, size) > width:
            c.drawString(x, y, line); y -= lead; line = w
        else:
            line = t
    if line: c.drawString(x, y, line); y -= lead
    return y

def figure(c, x, y, w, h, labels=True):
    c.setStrokeColorRGB(.2,.3,.6); c.setFillColorRGB(.85,.9,1)
    c.rect(x, y, w, h, fill=1)
    c.setFillColorRGB(.9,.5,.3); c.circle(x+w*.3, y+h*.5, h*.25, fill=1)
    c.setFillColorRGB(.3,.6,.4); c.rect(x+w*.55, y+h*.2, w*.3, h*.55, fill=1)
    c.setFillColorRGB(0,0,0)
    if labels:
        c.setFont("Helvetica", 7); c.drawString(x+5, y+5, "x (m)"); c.drawString(x+w*.55, y+h*.8, "layer B")

def table(c, x, y, w, rows=5, cols=4):
    c.setFont("Times-Roman", 9.5); rh = 13
    c.line(x, y, x+w, y)
    for r in range(rows):
        yy = y - (r+1)*rh + 3
        for k in range(cols):
            txt = ["Material", "k (W/mK)", "rho", "cp"][k] if r == 0 else f"{random.random()*100:.2f}" if k else f"Mat-{r}"
            c.drawString(x + k*w/cols + 4, yy, txt)
        if r == 0: c.line(x, y-rh-1, x+w, y-rh-1)
    c.line(x, y-rows*rh-2, x+w, y-rows*rh-2)
    return y - rows*rh - 2

# ---------------- (a) textbook, single column, no links ----------------
c = canvas.Canvas("out/textbook.pdf", pagesize=letter)
L, R = 72, W-72
# List of figures
c.setFont("Times-Bold", 16); c.drawString(L, H-90, "List of Figures")
y = H-120; c.setFont("Times-Roman", 10.5)
for i,(n,t,p) in enumerate([("3.1","Heat flow through a composite wall",3),("3.2","Temperature profile",4),("3.3","Fin geometry",5),("3.4","Contact resistance",5),("3.5","Cylinder shell",6),("3.6","Sphere",6)]):
    s = f"Figure {n} {t} "; c.drawString(L, y, s + "." * 60 + f" {p}"); y -= 15
c.showPage()
# p2: chapter text referencing figures
c.setFont("Times-Bold", 18); c.drawString(L, H-100, "Chapter 3  Conduction")
y = para(c, L, H-130, R-L, 180, inject={20: "Figure 3.1 shows", 60: "(see Table 3.2)", 120: "as illustrated in Figure 3.2 and Table 3.2,"})
y = para(c, L, y-10, R-L, 150, inject={30: "Figures 3.1 and 3.2 compare"})
c.drawCentredString(W/2, 40, "2"); c.showPage()
# p3: paragraph, figure with caption BELOW, paragraph
y = para(c, L, H-80, R-L, 90)
figure(c, L+60, y-230, R-L-120, 210)
c.setFont("Times-Bold", 9.5); c.drawString(L+40, y-250, "Figure 3.1"); c.setFont("Times-Roman", 9.5)
c.drawString(L+92, y-250, "Heat flow through a composite wall made of two layers A and B with different")
c.drawString(L+40, y-262, "thermal conductivities; arrows indicate the direction of the heat flux.")
y = para(c, L, y-290, R-L, 120, inject={10: "In Figure 3.1 the"})
c.drawCentredString(W/2, 40, "3"); c.showPage()
# p4: table with caption ABOVE, then figure 3.2 at bottom with caption below
y = para(c, L, H-80, R-L, 70)
c.setFont("Times-Bold", 9.5); c.drawString(L+40, y-20, "Table 3.2"); c.setFont("Times-Roman", 9.5); c.drawString(L+92, y-20, "Thermal properties of common wall materials at 300 K.")
y = table(c, L+40, y-30, R-L-80, rows=7)
y = para(c, L, y-24, R-L, 80)
figure(c, L+100, 110, R-L-200, y-140, labels=False)
c.setFont("Times-Bold", 9.5); c.drawString(L+100, 92, "Figure 3.2"); c.setFont("Times-Roman", 9.5); c.drawString(L+152, 92, "Temperature profile across the wall.")
c.drawCentredString(W/2, 40, "4"); c.showPage()
c.save()

# ---------------- (b) IEEE two-column ----------------
c = canvas.Canvas("out/ieee.pdf", pagesize=letter)
cw = (W - 2*54 - 18) / 2; LX, RX = 54, 54 + cw + 18
c.setFont("Times-Roman", 22); c.drawCentredString(W/2, H-70, "A Study of Layered Walls")
c.setFont("Times-Roman", 11); c.drawCentredString(W/2, H-92, "Anonymous Authors")
y = para(c, LX, H-130, cw, 200, size=10, lead=12, inject={15: "Fig. 1 shows", 80: "and TABLE I", 140: "(Figs. 1 and 2)"})
y2 = para(c, RX, H-130, cw, 80, size=10, lead=12, inject={30: "in Table I."})
figure(c, RX+10, y2-170, cw-20, 150)
c.setFont("Times-Roman", 8); c.drawString(RX, y2-182, "Fig. 1.  Simulated temperature field for the two-layer wall; the left")
c.drawString(RX, y2-192, "boundary is held at 300 K.")
y2 = para(c, RX, y2-210, cw, 60, size=10, lead=12)
c.showPage()
y = para(c, LX, H-60, cw, 120, size=10, lead=12, inject={40: "Fig. 2 and Table II"})
c.setFont("Times-Roman", 8); c.drawCentredString(RX+cw/2, H-62, "TABLE I"); c.drawCentredString(RX+cw/2, H-72, "COMPARISON OF WALL MATERIALS")
yy = table(c, RX+5, H-80, cw-10, rows=6)
para(c, RX, yy-20, cw, 90, size=10, lead=12)
figure(c, LX+10, y-180, cw-20, 160)
c.setFont("Times-Roman", 8); c.drawString(LX, y-192, "Fig. 2.  Heat flux versus thickness.")
para(c, LX, y-215, cw, 40, size=10, lead=12)
c.showPage(); c.save()

# ---------------- (c) Chinese textbook ----------------
if not os.path.exists(CJK_FONT):
    raise SystemExit(f"zh.pdf skipped: no font at {CJK_FONT} (set CJK_FONT)")
pdfmetrics.registerFont(TTFont('ZH', CJK_FONT, subfontIndex=0))
c = canvas.Canvas("out/zh.pdf", pagesize=letter)
zh = "熱傳導方程式描述固體中溫度隨時間的變化我們利用它推導多層牆壁在穩態下的溫度分布並計算總熱阻"
def zpara(c, x, y, width, n, inject=None, size=11, lead=17):
    s = "".join(random.choice(zh) for _ in range(n))
    if inject:
        for k, v in sorted(inject.items(), reverse=True): s = s[:k] + v + s[k:]
    c.setFont("ZH", size); line = ""
    for ch in s:
        if c.stringWidth(line+ch, "ZH", size) > width: c.drawString(x, y, line); y -= lead; line = ch
        else: line += ch
    if line: c.drawString(x, y, line); y -= lead
    return y
y = zpara(c, L, H-90, R-L, 300, inject={40: "如圖 2-1 所示，", 150: "，詳見表 2-1。", 200: "代表3種"})
figure(c, L+80, y-220, R-L-160, 200)
c.setFont("ZH", 10); c.drawCentredString(W/2, y-240, "圖 2-1  雙層牆壁的熱流示意圖")
y = zpara(c, L, y-270, R-L, 200)
c.showPage()
c.setFont("ZH", 10); c.drawCentredString(W/2, H-80, "表 2-1  常見建材的熱傳導係數")
yy = table(c, L+60, H-90, R-L-120, rows=6)
zpara(c, L, yy-30, R-L, 300)
c.showPage(); c.save()
print("ok")
