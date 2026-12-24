# Shipment

Class in Shipping, approved. Page: https://mluttikh.github.io/acme-logistics-demo/preview/pr-17/o/Shipment.html. IRI: <https://example.org/acme/def/ontology/Shipment>

A collection of goods transported together from one shipper to one consignee under a single transport contract.

- Shipment is a top class: it is not a kind of another class.
- Every Shipment contains unit: at least one Shipping unit.
- Every Shipment has consignee: exactly 1 Consignee.
- Every Shipment has shipper: exactly 1 Shipper.
- No two have the same tracking number.
- It has 1 narrower class: Road shipment.
