import argparse
import csv
import hashlib
import re
from collections import Counter
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from openpyxl import load_workbook


SHEETS = {
    "ISD": ("insumo", "nao_desonerado"),
    "ICD": ("insumo", "desonerado"),
    "CSD": ("composicao", "nao_desonerado"),
    "CCD": ("composicao", "desonerado"),
}
STATES = ("SP", "RJ")
COMPOSITION_LINK = re.compile(r'^=HYPERLINK\(.*MATCH\((\d+),.*\),(\d+)\)$', re.IGNORECASE)
FIELDS = (
    "competencia", "uf", "regime", "tipo", "codigo", "descricao",
    "unidade", "grupo", "preco", "arquivo_sha256", "preco_mao_obra",
)


def labor_shares(contents, month):
    workbook = load_workbook(BytesIO(contents), read_only=True, data_only=True)
    shares = {}
    try:
        for sheet in workbook:
            regime = {"COM": "desonerado", "SEM": "nao_desonerado"}.get(sheet.title.split()[0])
            if not regime:
                continue
            rows = sheet.iter_rows(values_only=True)
            headers = [next(rows) for _ in range(6)]
            if headers[2][1] != month.strftime("%m/%Y"):
                raise ValueError("Competência divergente no relatório de mão de obra.")
            positions = {state: headers[5].index(state) for state in STATES}
            for row in rows:
                code = row[1]
                if not isinstance(code, int) or code <= 0:
                    continue
                for uf, column in positions.items():
                    value = row[column]
                    if isinstance(value, (float, int)) and 0 <= value <= 1:
                        shares[regime, uf, code] = Decimal(str(value))
    finally:
        workbook.close()
    if not shares:
        raise ValueError("Relatório de mão de obra sem percentuais numéricos.")
    return shares


def extract(archive, month):
    raw = archive.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    with ZipFile(BytesIO(raw)) as bundle:
        name, = [name for name in bundle.namelist() if Path(name).name.startswith("SINAPI_Refer")]
        contents = bundle.read(name)
        labor_name, = [name for name in bundle.namelist() if Path(name).name.startswith("SINAPI_mao_de_obra")]
        shares = labor_shares(bundle.read(labor_name), month)
    workbook = load_workbook(BytesIO(contents), read_only=True, data_only=True)
    formulas = load_workbook(BytesIO(contents), read_only=True, data_only=False)
    records = []
    skipped = Counter()
    try:
        for sheet, (item_type, regime) in SHEETS.items():
            rows = workbook[sheet].iter_rows(values_only=True)
            headers = [next(rows) for _ in range(10)]
            if headers[2][1] != month.strftime("%m/%Y"):
                raise ValueError(f"{sheet}: competência divergente ({headers[2][1]})")
            state_header = headers[9 if item_type == "insumo" else 8]
            positions = {state: state_header.index(state) for state in STATES}
            # CAIXA's composition hyperlinks can cache zero instead of their displayed code.
            source_codes = (
                (row[0] for row in formulas[sheet].iter_rows(
                    min_row=11, min_col=2, max_col=2, values_only=True
                )) if item_type == "composicao" else None
            )
            for row in rows:
                group, code, description, unit = row[:4]
                if source_codes is not None:
                    formula = next(source_codes)
                    if description and code == 0 and isinstance(formula, str):
                        match = COMPOSITION_LINK.fullmatch(formula)
                        if not match or match[1] != match[2]:
                            raise ValueError(f"{sheet}: fórmula de código não reconhecida: {formula}")
                        code = int(match[1])
                if not isinstance(code, int) or code <= 0:
                    if description:
                        skipped[sheet, "sem código válido"] += 1
                    continue
                if not description or not unit:
                    raise ValueError(f"{sheet}: cadastro incompleto para {code}")
                for state, column in positions.items():
                    value = row[column]
                    if value in (None, "-", 0):
                        skipped[sheet, state] += 1
                        continue
                    if not isinstance(value, (int, float)) or value < 0:
                        raise ValueError(f"{sheet}/{state}: preço inválido para {code}: {value!r}")
                    price = Decimal(str(value))
                    share = shares.get((regime, state, code)) if item_type == "composicao" else None
                    labor = (price * share).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if share is not None else None
                    records.append((month.date().isoformat(), state, regime, item_type, code,
                                    description.strip(), unit.strip(), str(group or "").strip(),
                                    price, digest, labor))
    finally:
        workbook.close()
        formulas.close()
    counts = Counter(record[1:4] for record in records)
    if len(counts) != len(SHEETS) * len(STATES):
        raise ValueError("Há combinações de tipo, estado e regime sem preços.")
    keys = {record[:5] for record in records}
    if len(keys) != len(records):
        raise ValueError(f"Há {len(records) - len(keys)} registros com chave duplicada.")
    return records, counts, skipped


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("zip", type=Path)
    parser.add_argument("month", help="AAAA-MM")
    parser.add_argument("csv", type=Path)
    args = parser.parse_args()
    month = datetime.strptime(args.month, "%Y-%m")
    records, counts, skipped = extract(args.zip, month)
    with args.csv.open("w", encoding="utf-8", newline="") as target:
        writer = csv.writer(target, lineterminator="\n")
        writer.writerow(FIELDS)
        writer.writerows(records)
    for key, count in sorted(counts.items()):
        print(*key, count)
    for key, count in sorted(skipped.items()):
        print("Ignorados:", *key, count)


if __name__ == "__main__":
    main()
