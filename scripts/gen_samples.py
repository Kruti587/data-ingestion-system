#!/usr/bin/env python3
"""Regenerates the sample input files in ../samples (CSV, XLSX, JSON, TXT, PDF + error-case files)."""
import csv, json, os, datetime
import openpyxl
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "samples")
os.makedirs(OUT, exist_ok=True)
HEAD = ["customer_id", "name", "email", "phone", "city", "amount", "order_date"]
NAMES = ["ravi KUMAR", "Meera nair", "ARJUN rao", "divya K", "Sunil Patil", "anita SHETTY", "Kiran gowda", "pooja HEGDE",
         "Naveen raj", "Lakshmi DEVI", "Harish babu", "sneha R", "Vikram ADIGA", "Rekha m", "Prakash JOSHI", "Asha bhat",
         "Manoj kamath", "Shruti PAI", "Deepak nayak", "Chitra S", "Ganesh murthy", "Bhavya N", "Rohit sharma", "Kavya LAKSHMI",
         "Suresh KULKARNI", "Tejas gowda", "Nandini rao", "Mohan das", "Roopa k", "Vinay hegde", "Sahana M", "Jagadish p",
         "Usha rani", "Pavan kumar", "Yashas B", "Netra S", "Sagar patil", "Rashmi D", "Darshan K", "Veena shenoy"]
CITIES = ["bengaluru", "Mysuru", "HUBBALLI", "mangaluru", "Belagavi", "udupi", "Shivamogga", "Tumakuru"]

def good(prefix, i, city=True, amount=True):
    n = NAMES[(i - 1) % len(NAMES)]
    first = n.split()[0].lower()
    return [f"{prefix}{i:03d}", n, f"{first}{i}@Example.com", f"+91 98{450 + i:03d}-{10000 + i * 7:05d}",
            CITIES[i % len(CITIES)] if city else "", f"{1000 + i * 137.5:,.2f}" if amount else "",
            f"2025-{(i % 12) + 1:02d}-{(i % 27) + 1:02d}"]

# ---- 1) clean CSV: 40 valid rows
with open(f"{OUT}/customers_clean.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f); w.writerow(HEAD)
    for i in range(1, 41): w.writerow(good("C", i))

# ---- 2) dirty CSV: 20 valid + 3 in-file duplicates + 7 invalid = 30 rows
rows = [good("D", i, city=(i % 5 != 0), amount=(i % 7 != 0)) for i in range(1, 21)]   # D005,D010,D015,D020 no city; D007,D014 no amount
rows += [rows[2][:], rows[6][:], rows[10][:]]                                          # duplicates of D003, D007, D011
bad = [good("D", 21), good("D", 22), good("D", 23), good("D", 24), good("D", 25), good("D", 26), good("D", 27)]
bad[0][2] = "ravi.at.example.com"      # D021 invalid email
bad[1][1] = ""                         # D022 missing name
bad[2][3] = "12345"                    # D023 invalid phone
bad[3][5] = "abc"                      # D024 invalid amount
bad[4][6] = "31/02/2025"               # D025 impossible date
bad[5][0] = ""                         # D026 missing customer id
bad[6][2] = ""                         # D027 missing email
rows += bad
with open(f"{OUT}/customers_dirty.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f); w.writerow(HEAD); w.writerows(rows)

# ---- 3) Excel: 25 rows, real date + number cells, 2 bad rows (different header names on purpose)
wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Orders"
ws.append(["Customer ID", "Customer Name", "Email Address", "Mobile", "City", "Order Amount", "Order Date"])
for i in range(1, 24):
    g = good("E", i)
    ws.append([g[0], g[1], g[2], g[3], g[4], 1000 + i * 137.5, datetime.date(2025, (i % 12) + 1, (i % 27) + 1)])
ws.append(["E024", "Bad Email Person", "nobody@", "9845012345", "Mysuru", 500, datetime.date(2025, 5, 5)])
ws.append(["E025", "", "noname@example.com", "9845012346", "Udupi", 700, datetime.date(2025, 5, 6)])
wb.save(f"{OUT}/customers.xlsx")

# ---- 4) JSON: 15 rows, 2 bad
js = []
for i in range(1, 14):
    g = good("J", i)
    js.append({"customer_id": g[0], "name": g[1], "email": g[2], "phone": g[3], "city": g[4], "amount": 1000 + i * 137.5, "order_date": g[6]})
js.append({"customer_id": "J014", "name": "Json Bad Amount", "email": "jb@example.com", "amount": "ten rupees"})
js.append({"customer_id": "J015", "name": "Json Bad Date", "email": "jd@example.com", "order_date": "2025-13-45"})
json.dump(js, open(f"{OUT}/customers.json", "w"), indent=2)

# ---- 5) TXT (pipe delimited): 12 rows, 1 bad
lines = ["customer_id|name|email|phone|city|amount|order_date"]
for i in range(1, 12): lines.append("|".join(good("T", i)).replace(",", ""))
lines.append("T012|Txt Bad|txt-bad@@example.com|9845099999|Udupi|300|2025-06-06")
open(f"{OUT}/customers.txt", "w").write("\n".join(lines) + "\n")

# ---- 6) PDF: 10 rows of comma separated text (text-based PDF)
c = canvas.Canvas(f"{OUT}/customers.pdf", pagesize=A4); c.setFont("Courier", 8)
y = 800
pdf_lines = [",".join(HEAD)] + [",".join(x.replace(",", "") for x in good("P", i)) for i in range(1, 11)]
for ln in pdf_lines:
    c.drawString(30, y, ln); y -= 14
c.save()

# ---- 7) error-handling demo files
open(f"{OUT}/empty_header_only.csv", "w").write(",".join(HEAD) + "\n")
open(f"{OUT}/corrupt.xlsx", "w").write("this is not really an excel file")
print("samples written to", os.path.abspath(OUT))
