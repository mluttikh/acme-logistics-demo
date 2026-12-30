# Road shipment

Class in Shipping, draft. Page: https://mluttikh.github.io/acme-logistics-demo/preview/pr-29/o/RoadShipment.html. IRI: <https://example.org/acme/def/ontology/RoadShipment>

A shipment that travels by road, such as by truck.

- Every Road shipment is a Shipment.
- Anything that is Shipment and (uses transport mode: Road transport) is a Road shipment, and the other way round.
- Every Road shipment contains unit: at least one Shipping unit (as every Shipment).
- Every Road shipment has consignee: exactly 1 Consignee (as every Shipment).
- Every Road shipment has shipper: exactly 1 Shipper (as every Shipment).
