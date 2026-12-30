# Changelog

The releases of this vocabulary, newest first (written by `termloom release prepare`).

## 1.2.0 (2026-12-30)

The transport modes exist once now: *Road transport*, *Rail transport*, *Sea transport* and *Air transport* are the values of the class
*Transport mode*. Does your data use the old identifiers, such as `acmeid:road`? They still exist, and each one points to its term
(`acme:road-transport`). Use the term from now on: a *Road shipment* is a shipment that uses *Road transport*.

A gross weight can be of a shipment too, not only of a shipping unit.

8 changes since 1.1.1: 0 new, 8 changed, 0 removed.

### Changed

- **Euro pallet** (`acme:euro-pallet`): added the sources *acme:sources/en-13698-1*, *acme:sources/epal* and removed the sources "EN 13698-1:2003", *https://www.epal-pallets.org/*.
- **Road shipment** (`acmeo:RoadShipment`): the equivalent class changed from *Shipment and (uses transport mode: Road)* to *Shipment and (uses transport mode: Road transport)*.
- **Transport mode** (`acmeo:TransportMode`): added the equivalent class *a term under Transport mode*.
- **gross weight** (`acmeo:grossWeight`): the definition changed from "The weight of the unit including packaging, in kilograms." (en) to "The weight of a shipping unit or a shipment, including packaging, in kilograms." (en); the domain changed from *Shipping unit* to *Shipping unit or Shipment*.
- **Air** (`acmeid:air`): removed the definition "Transport by aircraft." (en); added the deprecated mark "true"; added the history note "Replaced on 2026-12-30: the term "Air transport" is the value now." (en); added the replacement *Air transport*; is now deprecated (was approved).
- **Rail** (`acmeid:rail`): removed the definition "Transport by train over the rail network." (en); added the deprecated mark "true"; added the history note "Replaced on 2026-12-30: the term "Rail transport" is the value now." (en); added the replacement *Rail transport*; is now deprecated (was approved).
- **Road** (`acmeid:road`): removed the definition "Transport by truck or van over public roads." (en); added the deprecated mark "true"; added the history note "Replaced on 2026-12-30: the term "Road transport" is the value now." (en); added the replacement *Road transport*; is now deprecated (was approved).
- **Sea** (`acmeid:sea`): removed the definition "Transport by ship." (en); added the deprecated mark "true"; added the history note "Replaced on 2026-12-30: the term "Sea transport" is the value now." (en); added the replacement *Sea transport*; is now deprecated (was approved).

## 1.1.1 (2026-12-24)

No term changes. The digest, which data models read, now says how to open a term in the editor on the website, and how to
start a new one there.

## 1.1.0 (2026-12-24)

1 change since 1.0.1: 1 new, 0 changed, 0 removed.

### New

- New term **Quantity on hand** (`acme:quantity-on-hand`): The number of units of a stock-keeping unit in stock at one moment.

## 1.0.1 (2026-12-24)

No term changes. The digest, which data models read, now says how many each side of a relationship has: exactly one
Shipper per Shipment, for example.

## 1.0.0 (2026-12-23)

The first release: 39 terms, 11 classes and 8 properties, in the modules *Shipping*, *Warehousing*.
