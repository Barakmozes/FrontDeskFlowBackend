/**
 * Prisma Seed: Hotel / PMS defaults
 * -----------------------------------------------------------
 * Run:
 *   npx prisma db seed
 *
 * Notes:
 * - This seed is additive and will NOT delete existing data.
 * - It creates a minimal "Hotel" structure (Areas=floors, Tables=rooms) so the new UI has data to render.
 */
import { PrismaClient, Role, Permission, UnitKind, RoomStatus, TaxType, FeeFrequency, CancellationPolicyType } from "@prisma/client";

const prisma = new PrismaClient();

async function seedRolePermissions() {
  const map: Record<Role, Permission[]> = {
    [Role.ADMIN]: [
      Permission.HOTEL_VIEW,
      Permission.HOTEL_EDIT,
      Permission.HOTEL_CANCEL,
      Permission.HOTEL_PRICING,
      Permission.HOTEL_REFUNDS,
      Permission.HOTEL_REPORTS,
      Permission.HOTEL_ADMIN,
      Permission.HOUSEKEEPING_UPDATE,
      Permission.TASK_MANAGE,
      Permission.MESSAGING_SEND,
    ],
    [Role.MANAGER]: [
      Permission.HOTEL_VIEW,
      Permission.HOTEL_EDIT,
      Permission.HOTEL_CANCEL,
      Permission.HOTEL_PRICING,
      Permission.HOTEL_REPORTS,
      Permission.HOUSEKEEPING_UPDATE,
      Permission.TASK_MANAGE,
      Permission.MESSAGING_SEND,
    ],
    [Role.RECEPTION]: [
      Permission.HOTEL_VIEW,
      Permission.HOTEL_EDIT,
      Permission.HOTEL_CANCEL,
      Permission.MESSAGING_SEND,
    ],
    [Role.HOUSEKEEPING]: [Permission.HOTEL_VIEW, Permission.HOUSEKEEPING_UPDATE],
    [Role.ACCOUNTING]: [
      Permission.HOTEL_VIEW,
      Permission.HOTEL_REPORTS,
      Permission.HOTEL_REFUNDS,
    ],
    // Existing restaurant roles kept as-is; default to HOTEL_VIEW only.
    [Role.USER]: [Permission.HOTEL_VIEW],
    [Role.WAITER]: [Permission.HOTEL_VIEW],
    [Role.CHEF]: [Permission.HOTEL_VIEW],
    [Role.DELIVERY]: [Permission.HOTEL_VIEW],
  };

  for (const [role, perms] of Object.entries(map) as Array<[Role, Permission[]]>) {
    for (const permission of perms) {
      await prisma.rolePermission.upsert({
        where: { role_permission: { role, permission } },
        create: { role, permission },
        update: {},
      });
    }
  }
}

async function seedHotelAreasAndRooms() {
  // Create a root "Hotel" area (acts as a parent, floors as children)
  const hotel = await prisma.area.upsert({
    where: { name: "Hotel" },
    create: { name: "Hotel", description: "Hotel root (floors under this area)" },
    update: {},
  });

  const floor1 = await prisma.area.upsert({
    where: { name: "Floor 1" },
    create: { name: "Floor 1", parentId: hotel.id },
    update: { parentId: hotel.id },
  });

  const floor2 = await prisma.area.upsert({
    where: { name: "Floor 2" },
    create: { name: "Floor 2", parentId: hotel.id },
    update: { parentId: hotel.id },
  });

  // Amenities (minimal set)
  const wifi = await prisma.amenity.upsert({
    where: { code: "WIFI" },
    create: { code: "WIFI", name: "Wi‑Fi", category: "General" },
    update: {},
  });

  const breakfast = await prisma.amenity.upsert({
    where: { code: "BREAKFAST" },
    create: { code: "BREAKFAST", name: "Breakfast", category: "Food" },
    update: {},
  });

  const accessible = await prisma.amenity.upsert({
    where: { code: "ACCESSIBLE" },
    create: { code: "ACCESSIBLE", name: "Accessible", category: "Accessibility" },
    update: {},
  });

  // Room types
  const standard = await prisma.roomType.upsert({
    where: { code: "STD" },
    create: {
      code: "STD",
      name: "Standard",
      baseRate: 120,
      capacityAdults: 2,
      capacityChildren: 1,
    },
    update: {},
  });

  const deluxe = await prisma.roomType.upsert({
    where: { code: "DLX" },
    create: {
      code: "DLX",
      name: "Deluxe",
      baseRate: 180,
      capacityAdults: 3,
      capacityChildren: 1,
    },
    update: {},
  });

  const accessibleType = await prisma.roomType.upsert({
    where: { code: "ACC" },
    create: {
      code: "ACC",
      name: "Accessible",
      baseRate: 140,
      capacityAdults: 2,
      capacityChildren: 1,
      accessibilityTags: ["WHEELCHAIR"],
    },
    update: {},
  });

  // Attach amenities to room types (idempotent)
  const attachAmenity = async (roomTypeId: string, amenityId: string) => {
    await prisma.roomTypeAmenity.upsert({
      where: { roomTypeId_amenityId: { roomTypeId, amenityId } },
      create: { roomTypeId, amenityId },
      update: {},
    });
  };

  await attachAmenity(standard.id, wifi.id);
  await attachAmenity(standard.id, breakfast.id);

  await attachAmenity(deluxe.id, wifi.id);
  await attachAmenity(deluxe.id, breakfast.id);

  await attachAmenity(accessibleType.id, wifi.id);
  await attachAmenity(accessibleType.id, accessible.id);

  // Taxes / Fees (example)
  const vat = await prisma.tax.upsert({
    where: { name: "VAT" },
    create: { name: "VAT", type: TaxType.PERCENT, value: 17, appliesTo: ["ROOM_NIGHT", "EXTRA", "ROOM_SERVICE"] },
    update: {},
  });

  const cityTax = await prisma.fee.upsert({
    where: { name: "City Tax" },
    create: { name: "City Tax", type: TaxType.FIXED, value: 5, frequency: FeeFrequency.PER_NIGHT },
    update: {},
  });

  // Rate plan
  const rack = await prisma.ratePlan.upsert({
    where: { code: "RACK" },
    create: { code: "RACK", name: "Rack Rate", defaultTaxId: vat.id, defaultFeeId: cityTax.id },
    update: { defaultTaxId: vat.id, defaultFeeId: cityTax.id },
  });

  // Cancellation policies
  await prisma.cancellationPolicy.upsert({
    where: { name: "Flexible 48h" },
    create: {
      name: "Flexible 48h",
      type: CancellationPolicyType.FLEXIBLE,
      rules: {
        tiers: [
          { hoursBefore: 48, type: "PERCENT_STAY", value: 0 },
          { hoursBefore: 0, type: "PERCENT_FIRST_NIGHT", value: 100 },
        ],
        noShow: { type: "PERCENT_FIRST_NIGHT", value: 100 },
      },
    },
    update: {},
  });

  await prisma.cancellationPolicy.upsert({
    where: { name: "Non‑Refundable" },
    create: {
      name: "Non‑Refundable",
      type: CancellationPolicyType.NON_REFUNDABLE,
      rules: {
        tiers: [{ hoursBefore: 999999, type: "PERCENT_STAY", value: 100 }],
        noShow: { type: "PERCENT_STAY", value: 100 },
      },
    },
    update: {},
  });

  // Create some rooms (Tables with kind=ROOM)
  const rooms = [
    { areaId: floor1.id, roomNumber: 101, typeId: standard.id },
    { areaId: floor1.id, roomNumber: 102, typeId: standard.id },
    { areaId: floor1.id, roomNumber: 103, typeId: deluxe.id },
    { areaId: floor2.id, roomNumber: 201, typeId: standard.id },
    { areaId: floor2.id, roomNumber: 202, typeId: deluxe.id },
    { areaId: floor2.id, roomNumber: 203, typeId: accessibleType.id },
  ];

  for (const r of rooms) {
    await prisma.table.upsert({
      where: { areaId_tableNumber: { areaId: r.areaId, tableNumber: r.roomNumber } },
      create: {
        areaId: r.areaId,
        tableNumber: r.roomNumber,
        diners: 2,
        reserved: false,
        specialRequests: [],
        position: { x: 0, y: 0 },
        kind: UnitKind.ROOM,
        roomStatus: RoomStatus.VACANT_CLEAN,
        roomTypeId: r.typeId,
        lastCleanedAt: new Date(),
      },
      update: {
        kind: UnitKind.ROOM,
        roomTypeId: r.typeId,
      },
    });
  }

  // Optional: ensure each floor has a grid config (if your UI expects it)
  for (const a of [hotel, floor1, floor2]) {
    await prisma.gridConfig.upsert({
      where: { areaId: a.id },
      create: { areaId: a.id, gridSize: 20 },
      update: {},
    });
  }

  // eslint-disable-next-line no-console
  console.log("✅ Seeded Hotel areas, room types, amenities, taxes/fees, and rooms.");
}

async function main() {
  await seedRolePermissions();
  await seedHotelAreasAndRooms();
}

main()
  .catch((e) => {
    // eslint-disable-next-line no-console
    console.error("Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
