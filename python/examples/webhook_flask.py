import os
from flask import Flask, request
from hunks_sms import construct_event, WebhookSignatureError

app = Flask(__name__)

@app.post("/hunks")
def hunks():
    try:
        event = construct_event(request.get_data(), request.headers, os.environ["HUNKS_WEBHOOK_SECRET"])
    except WebhookSignatureError:
        return "", 400
    if event["event"] == "message.received":
        print("SMS:", event["body"])
    return "", 200
