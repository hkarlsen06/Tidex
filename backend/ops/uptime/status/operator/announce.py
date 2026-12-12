"""Post an investigation update locally through the incident desk's write path."""
import argparse
import json
from pathlib import Path
import sys
from uuid import NAMESPACE_URL, uuid5

from publish import INCIDENTS, PRODUCTS, append, field, notices

EVENTS = Path.home() / ".local/state/uptime-investigations/events.json"
TEST = "[TEST] "


def write(path, event, product, stage, title, message, existing=None):
    test = event["checks"] == ["Status page drill"]
    if test and existing:
        raise ValueError("drills use their own incident")
    link = "https://" + PRODUCTS[product]["domain"] + "/#incident-"
    uid = existing or str(uuid5(NAMESPACE_URL, link + event["id"]))
    prior = next((e for e in notices(path, product) if e["id"] == uid), None)
    if existing and not prior:
        raise ValueError("unknown incident for this product")
    if prior:
        title = prior["title"]
    elif stage != "investigating":
        raise ValueError("open the incident with investigating first")
    else:
        title = field({"title": title}, "title", 140)
        if test:
            title = TEST + title.removeprefix(TEST)
    if title.startswith(TEST) != test:
        raise ValueError("test and production incidents must stay separate")
    message = field({"message": message}, "message", 4000)
    if test:
        message = TEST + message.removeprefix(TEST)
    items = prior["items"] if prior else []
    if any(item["stage"] == stage and item["body"] == message for item in items):
        return link + uid
    append(path, dict(id=uid, product=product, stage=stage, title=title,
                      message=message, version=len(items)))
    return link + uid


def main():
    if sys.argv[1:] == ["--list"]:
        for slug in PRODUCTS:
            for event in notices(INCIDENTS, slug):
                if event["items"][0]["stage"] != "resolved":
                    print(slug, event["id"], json.dumps(event["title"]))
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("event")
    parser.add_argument("product", choices=PRODUCTS)
    parser.add_argument("stage", choices=["investigating", "identified", "monitoring", "resolved"])
    parser.add_argument("--title")
    parser.add_argument("--existing")
    args = parser.parse_args()
    receipts = json.loads(EVENTS.read_text()).get("receipts", [])
    record = next((e for e in receipts if e["id"] == args.event and e.get("threadId")), None)
    if not record:
        parser.error("no recorded T3 investigation for this event")
    try:
        print(write(INCIDENTS, record, args.product, args.stage, args.title, sys.stdin.read(), args.existing))
    except ValueError as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
