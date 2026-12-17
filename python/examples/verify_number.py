import os
from hunks_sms import HunksSMS, CodeTimeoutError

hunks = HunksSMS(os.environ["HUNKS_API_KEY"])

price = hunks.virtual_numbers.price("wa", 187)
if price["available"] == 0:
    raise SystemExit("Out of stock")
print(f"WhatsApp costs ${price['userPrice']}")

num = hunks.virtual_numbers.buy("wa", 187)
print("Use this number:", num["phoneNumber"])
try:
    done = hunks.virtual_numbers.wait_for_code(num["activationId"], timeout=120, cancel_on_timeout=True)
    print("Code:", done["code"])
except CodeTimeoutError:
    print("No code, activation cancelled and refunded.")
