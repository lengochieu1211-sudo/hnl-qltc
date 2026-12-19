"""Independent verifier for the TEST-only native JSON format; no integrations or writes."""
import argparse
from collections import defaultdict
from decimal import Decimal, localcontext
import json
from pathlib import Path
import re
import unicodedata

QUANTITY = re.compile(r'(?:0|[1-9][0-9]*)(?:\.[0-9]+)?')
def clean(value):
    if not isinstance(value, str):
        raise ValueError('Expected a string')
    return ' '.join(unicodedata.normalize('NFC', value).split())

def required(record, key):
    value = clean(record.get(key))
    if not value:
        raise ValueError(f'Missing {key}')
    return value

def decimal_text(d):
    s = format(d, 'f')
    return s.rstrip('0').rstrip('.') if '.' in s else s

def read_unique_json(path):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError(f'Duplicate field: {key}')
            result[key] = value
        return result
    return json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=unique)

def verify(doc):
    if not isinstance(doc, dict) or doc.get('format') != 'hnl-qltc-native-p0' or type(doc.get('version')) is not int or doc['version'] != 1:
        raise ValueError('Not a supported native P0 file; not a production backup format')
    project = doc['project']
    project_id = required(project, 'id')
    required(project, 'name')
    rooms = doc['rooms']
    if not isinstance(rooms, list):
        raise ValueError('rooms must be an array')
    found_rooms, totals = set(), defaultdict(lambda: Decimal(0))
    unresolved, item_count = 0, 0
    with localcontext() as ctx:
        ctx.prec = 120
        for room in rooms:
            room_id = required(room, 'id')
            required(room, 'name')
            if room_id in found_rooms:
                raise ValueError('Duplicate room ID')
            found_rooms.add(room_id)
            if not isinstance(room['items'], list):
                raise ValueError('items must be an array')
            item_ids = set()
            for item in room['items']:
                item_id = required(item, 'id')
                if item_id in item_ids:
                    raise ValueError('Duplicate stage ID inside a room')
                item_ids.add(item_id)
                main, child = (required(item, f).lower() for f in ('main','child'))
                unit = clean(item.get('unit')).lower()
                quantity = item.get('quantity')
                if not isinstance(quantity, str) or len(quantity)>80 or not QUANTITY.fullmatch(quantity):
                    raise ValueError('quantity must be a nonnegative canonical decimal string')
                item_count += 1
                if not unit:
                    unresolved += 1
                    continue
                if unit == 'm2':
                    unit = 'm²'
                totals[main, child, unit] += Decimal(quantity)
    return {
        'project_id': project_id, 'room_count': len(rooms), 'item_count': item_count,
        'groups': [dict(main=k[0], child=k[1], unit=k[2], quantity=decimal_text(totals[k])) for k in sorted(totals)],
        'unresolved': unresolved,
    }

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('export', type=Path)
    parser.add_argument('--expected', type=Path)
    args = parser.parse_args()
    try:
        actual = verify(read_unique_json(args.export))
        if args.expected is not None:
            expected = read_unique_json(args.expected)
            key = lambda row:(row['main'],row['child'],row['unit'])
            expected['groups'].sort(key=key)
            if actual != expected:
                raise ValueError(f'Export differs from expected: {actual!r}')
    except (ValueError, TypeError, KeyError, OSError, AttributeError) as err:
        parser.exit(1, f'FAIL: {err}\n')
    print(json.dumps(actual, ensure_ascii=False, indent=2))
