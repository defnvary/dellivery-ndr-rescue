# Each run creates a new disposable tenant and synthetic shipment.
GET {{app_url}}/readyz
HTTP 200
[Asserts]
jsonpath "$.status" == "ready"

POST {{tms_url}}/v1/sandbox/tenants
Content-Type: application/json
{
  "name": "hurl-ndr-smoke-{{run_id}}"
}
HTTP 201
[Captures]
sandbox_key: jsonpath "$.api_key"

POST {{tms_url}}/v1/sandbox/ndr
Authorization: Bearer {{sandbox_key}}
Idempotency-Key: hurl-ndr-case-{{run_id}}
Content-Type: application/json
{
  "reason_code": "CUSTOMER_NOT_REACHABLE",
  "language": "en",
  "customer_name": "Synthetic Hurl Smoke"
}
HTTP 201
[Captures]
awb: jsonpath "$.awb"

POST {{app_url}}/api/eval/conversations
Content-Type: application/json
{
  "awb": "{{awb}}",
  "tms_api_key": "{{sandbox_key}}"
}
HTTP 200
[Captures]
conversation_id: jsonpath "$.conversation_id"
[Asserts]
jsonpath "$.messages[0].text" exists

POST {{app_url}}/api/eval/conversations/{{conversation_id}}/messages
Content-Type: application/json
{
  "text": "Please try again {{booking_date}} morning."
}
HTTP 200
[Asserts]
jsonpath "$.messages[0].text" contains "scheduled for {{booking_date}}"

# Read from TMS directly, not from the application timeline.
GET {{tms_url}}/v1/shipments/{{awb}}
Authorization: Bearer {{sandbox_key}}
HTTP 200
[Asserts]
jsonpath "$.awb" == "{{awb}}"
jsonpath "$.status" == "REATTEMPT_SCHEDULED"
jsonpath "$.next_attempt.date" == "{{booking_date}}"
jsonpath "$.next_attempt.slot" == "morning"
# Hurl returns a scalar for one JSONPath match and a list for multiple matches.
jsonpath "$.timeline[?(@.event == 'REATTEMPT_SCHEDULED')].event" == "REATTEMPT_SCHEDULED"
