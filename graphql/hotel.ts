/**
 * Hotel GraphQL module (typeDefs + resolvers)
 * -----------------------------------------------------------
 * Integrates with a typical GraphQL server that has:
 * - ctx.prisma: PrismaClient
 * - ctx.user: { email: string; role: Role } | null
 *
 * Example (Apollo):
 *   import { hotelTypeDefs, hotelResolvers } from "./graphql/hotel";
 *   const server = new ApolloServer({
 *     typeDefs: [baseTypeDefs, hotelTypeDefs],
 *     resolvers: merge(baseResolvers, hotelResolvers),
 *     context: ({ req }) => ({ prisma, user: req.user })
 *   })
 */
import { gql } from "graphql-tag";
import type { PrismaClient, Role } from "@prisma/client";
import {
  assignRoom,
  cancelBooking,
  checkIn,
  checkOut,
  createBooking,
  getBooking,
  getDailyOps,
  getRoomBoard,
  markNoShow,
  moveRoom,
  repriceBooking,
  updateBooking,
} from "../services/hotel/booking";
import { searchAvailability } from "../services/hotel/availability";
import { createTask, listTasks, updateTaskStatus, addTaskComment } from "../services/hotel/tasks";
import { queueMessage } from "../services/hotel/messaging";

export const hotelTypeDefs = gql`
  scalar DateTime
  scalar Json

  enum BookingStatus {
    PENDING
    CONFIRMED
    CHECKED_IN
    CHECKED_OUT
    CANCELLED
    NO_SHOW
  }

  enum RoomStatus {
    VACANT_CLEAN
    VACANT_DIRTY
    OCCUPIED
    OUT_OF_ORDER
    MAINTENANCE
  }

  enum BookingSource {
    WALK_IN
    PHONE
    WEBSITE
    OTA
    AGENT
    EMPLOYEE
  }

  enum DiscountType {
    PERCENT
    FIXED
  }

  enum TaskStatus {
    OPEN
    IN_PROGRESS
    DONE
    CANCELLED
  }

  enum TaskType {
    HOUSEKEEPING
    MAINTENANCE
    GUEST_REQUEST
    FRONT_DESK
    ACCOUNTING
    OTHER
  }

  enum TaskPriority {
    LOW
    NORMAL
    HIGH
    URGENT
  }

  enum MessageChannel {
    EMAIL
    SMS
  }

  type Guest {
    id: ID!
    firstName: String!
    lastName: String!
    email: String
    phone: String
    idNumber: String
    nationality: String
    notes: String
  }

  type RoomType {
    id: ID!
    code: String!
    name: String!
    description: String
    baseRate: Float!
    capacityAdults: Int!
    capacityChildren: Int!
    accessibilityTags: [String!]!
  }

  type Room {
    id: ID!
    roomNumber: Int!
    areaId: ID!
    areaName: String!
    roomTypeId: ID
    roomTypeName: String
    roomStatus: RoomStatus!
    needsCleaning: Boolean!
    lastCleanedAt: DateTime
    accessibilityTags: [String!]!
    blocks: [RoomBoardBlock!]!
  }

  type RoomBoardBlock {
    bookingRoomId: ID!
    bookingId: ID!
    startDate: DateTime!
    endDate: DateTime!
    status: BookingStatus!
    guestName: String!
    bookingNumber: String!
  }

  type RoomBoard {
    rangeStart: DateTime!
    rangeEnd: DateTime!
    rooms: [Room!]!
  }

  type BookingNight {
    id: ID!
    date: DateTime!
    finalRate: Float!
    taxAmount: Float!
    feeAmount: Float!
  }

  type BookingRoom {
    id: ID!
    lineId: String!
    startDate: DateTime!
    endDate: DateTime!
    roomId: ID
    roomTypeId: ID!
    roomType: RoomType!
    room: Room
    nights: [BookingNight!]!
  }

  type FolioLine {
    id: ID!
    type: String!
    description: String!
    quantity: Int!
    unitPrice: Float!
    amount: Float!
    serviceDate: DateTime
  }

  type Payment {
    id: ID!
    method: String!
    amount: Float!
    status: String!
    paidAt: DateTime!
  }

  type Invoice {
    id: ID!
    invoiceNumber: String!
    status: String!
    issuedAt: DateTime
    total: Float!
    taxTotal: Float!
    balanceDue: Float!
    pdfUrl: String
  }

  type Folio {
    id: ID!
    status: String!
    currency: String!
    lines: [FolioLine!]!
    payments: [Payment!]!
    invoices: [Invoice!]!
  }

  type Booking {
    id: ID!
    bookingNumber: String!
    status: BookingStatus!
    source: BookingSource!
    checkIn: DateTime!
    checkOut: DateTime!
    adults: Int!
    children: Int!
    guest: Guest!
    rooms: [BookingRoom!]!
    folio: Folio
    internalNotes: String
    guestNotes: String
  }

  input UpsertGuestInput {
    id: ID
    firstName: String!
    lastName: String!
    email: String
    phone: String
    idNumber: String
    nationality: String
    notes: String
  }

  input BookingRoomSelectionInput {
    roomId: ID
    roomTypeId: ID!
    adults: Int
    children: Int
    accessibilityRequired: Boolean
    requestedAccessibilityTags: [String!]
  }

  input BookingExtraInput {
    description: String!
    quantity: Int!
    unitPrice: Float!
    serviceDate: DateTime
  }

  input CreateBookingInput {
    guest: UpsertGuestInput!
    checkIn: DateTime!
    checkOut: DateTime!
    adults: Int!
    children: Int!
    source: BookingSource
    ratePlanId: ID
    cancellationPolicyId: ID
    discountType: DiscountType
    discountValue: Float
    internalNotes: String
    guestNotes: String
    rooms: [BookingRoomSelectionInput!]!
    extras: [BookingExtraInput!]
  }

  input UpdateBookingPatch {
    checkIn: DateTime
    checkOut: DateTime
    adults: Int
    children: Int
    internalNotes: String
    guestNotes: String
    ratePlanId: ID
    cancellationPolicyId: ID
    discountType: DiscountType
    discountValue: Float
  }

  type DailyOps {
    date: DateTime!
    arrivals: [Booking!]!
    departures: [Booking!]!
    inHouse: [Booking!]!
  }

  type AvailabilityRoom {
    id: ID!
    roomNumber: Int!
    areaId: ID!
    areaName: String!
    roomTypeId: ID
    roomTypeName: String
    roomStatus: String!
  }

  type AvailabilityRoomType {
    id: ID!
    code: String!
    name: String!
    availableCount: Int!
    quoteTotal: Float!
    nightsSubtotal: Float!
    taxesTotal: Float!
    feesTotal: Float!
  }

  input AvailabilityFilters {
    checkIn: DateTime!
    checkOut: DateTime!
    adults: Int!
    children: Int!
    roomTypeId: ID
    amenityIds: [ID!]
    accessibilityTags: [String!]
    minTotal: Float
    maxTotal: Float
    areaId: ID
  }

  type AvailabilityResult {
    availableRooms: [AvailabilityRoom!]!
    roomTypeSummaries: [AvailabilityRoomType!]!
  }

  type TaskComment {
    id: ID!
    body: String!
    createdAt: DateTime!
  }

  type EmployeeTask {
    id: ID!
    title: String!
    type: TaskType!
    priority: TaskPriority!
    status: TaskStatus!
    description: String
    roomId: ID
    bookingId: ID
    dueAt: DateTime
    completedAt: DateTime
    comments: [TaskComment!]!
    createdAt: DateTime!
  }

  input CreateTaskInput {
    title: String!
    type: TaskType
    priority: TaskPriority
    description: String
    roomId: ID
    bookingId: ID
    assignedToUserEmail: String
    dueAt: DateTime
  }

  type MessageLog {
    id: ID!
    bookingId: ID!
    channel: MessageChannel!
    to: String!
    subject: String
    body: String!
    status: String!
    createdAt: DateTime!
  }

  input QueueMessageInput {
    bookingId: ID!
    guestId: ID
    channel: MessageChannel!
    to: String!
    subject: String
    body: String!
  }

  type Query {
    hotelBooking(id: ID!): Booking!
    hotelDailyOps(date: DateTime!): DailyOps!
    hotelRoomBoard(rangeStart: DateTime!, rangeEnd: DateTime!, areaId: ID, roomTypeId: ID, roomStatus: RoomStatus): RoomBoard!
    hotelAvailability(filters: AvailabilityFilters!): AvailabilityResult!
    hotelTasks(status: TaskStatus, type: TaskType, roomId: ID, bookingId: ID, assignedToUserEmail: String): [EmployeeTask!]!
  }

  type Mutation {
    hotelCreateBooking(input: CreateBookingInput!): Booking!
    hotelUpdateBooking(id: ID!, patch: UpdateBookingPatch!): Booking!
    hotelRepriceBooking(id: ID!): Booking!

    hotelAssignRoom(bookingRoomId: ID!, roomId: ID): Booking!
    hotelMoveRoom(bookingRoomId: ID!, toRoomId: ID!, reason: String!): Booking!

    hotelCancelBooking(id: ID!, reason: String): Booking!
    hotelNoShowBooking(id: ID!, reason: String): Booking!

    hotelCheckIn(id: ID!, idVerified: Boolean!, termsAccepted: Boolean!, depositAmount: Float): Booking!
    hotelCheckOut(id: ID!, allowOpenBalance: Boolean, damageReport: String, minibarCharge: Float): Booking!

    hotelCreateTask(input: CreateTaskInput!): EmployeeTask!
    hotelUpdateTaskStatus(taskId: ID!, status: TaskStatus!): EmployeeTask!
    hotelAddTaskComment(taskId: ID!, body: String!): TaskComment!

    hotelQueueMessage(input: QueueMessageInput!): MessageLog!
  }
`;

type Ctx = {
  prisma: PrismaClient;
  user: { email: string; role: Role } | null;
};

export const hotelResolvers = {
  Query: {
    hotelBooking: (_: unknown, args: { id: string }, ctx: Ctx) => getBooking({ prisma: ctx.prisma, user: ctx.user, bookingId: args.id }),
    hotelDailyOps: (_: unknown, args: { date: Date }, ctx: Ctx) => getDailyOps({ prisma: ctx.prisma, user: ctx.user, date: args.date }),
    hotelRoomBoard: (_: unknown, args: any, ctx: Ctx) =>
      getRoomBoard({
        prisma: ctx.prisma,
        user: ctx.user,
        rangeStart: args.rangeStart,
        rangeEnd: args.rangeEnd,
        areaId: args.areaId ?? null,
        roomTypeId: args.roomTypeId ?? null,
        roomStatus: args.roomStatus ?? null,
      }),
    hotelAvailability: (_: unknown, args: any, ctx: Ctx) => searchAvailability(ctx.prisma, args.filters),
    hotelTasks: (_: unknown, args: any, ctx: Ctx) =>
      listTasks({
        prisma: ctx.prisma,
        user: ctx.user,
        filters: {
          status: args.status ?? null,
          type: args.type ?? null,
          roomId: args.roomId ?? null,
          bookingId: args.bookingId ?? null,
          assignedToUserEmail: args.assignedToUserEmail ?? null,
        },
      }),
  },
  Mutation: {
    hotelCreateBooking: (_: unknown, args: any, ctx: Ctx) => createBooking({ prisma: ctx.prisma, user: ctx.user, input: args.input }),
    hotelUpdateBooking: (_: unknown, args: any, ctx: Ctx) => updateBooking({ prisma: ctx.prisma, user: ctx.user, bookingId: args.id, patch: args.patch }),
    hotelRepriceBooking: (_: unknown, args: any, ctx: Ctx) => repriceBooking({ prisma: ctx.prisma, user: ctx.user, bookingId: args.id }),

    hotelAssignRoom: (_: unknown, args: any, ctx: Ctx) => assignRoom({ prisma: ctx.prisma, user: ctx.user, bookingRoomId: args.bookingRoomId, roomId: args.roomId ?? null }),
    hotelMoveRoom: (_: unknown, args: any, ctx: Ctx) => moveRoom({ prisma: ctx.prisma, user: ctx.user, bookingRoomId: args.bookingRoomId, toRoomId: args.toRoomId, reason: args.reason }),

    hotelCancelBooking: (_: unknown, args: any, ctx: Ctx) => cancelBooking({ prisma: ctx.prisma, user: ctx.user, bookingId: args.id, reason: args.reason ?? null }),
    hotelNoShowBooking: (_: unknown, args: any, ctx: Ctx) => markNoShow({ prisma: ctx.prisma, user: ctx.user, bookingId: args.id, reason: args.reason ?? null }),

    hotelCheckIn: (_: unknown, args: any, ctx: Ctx) =>
      checkIn({
        prisma: ctx.prisma,
        user: ctx.user,
        bookingId: args.id,
        idVerified: args.idVerified,
        termsAccepted: args.termsAccepted,
        depositAmount: args.depositAmount ?? null,
      }),
    hotelCheckOut: (_: unknown, args: any, ctx: Ctx) =>
      checkOut({
        prisma: ctx.prisma,
        user: ctx.user,
        bookingId: args.id,
        allowOpenBalance: args.allowOpenBalance ?? false,
        damageReport: args.damageReport ?? null,
        minibarCharge: args.minibarCharge ?? null,
      }),

    hotelCreateTask: (_: unknown, args: any, ctx: Ctx) => createTask({ prisma: ctx.prisma, user: ctx.user, input: args.input }),
    hotelUpdateTaskStatus: (_: unknown, args: any, ctx: Ctx) => updateTaskStatus({ prisma: ctx.prisma, user: ctx.user, taskId: args.taskId, status: args.status }),
    hotelAddTaskComment: (_: unknown, args: any, ctx: Ctx) => addTaskComment({ prisma: ctx.prisma, user: ctx.user, taskId: args.taskId, body: args.body }),

    hotelQueueMessage: (_: unknown, args: any, ctx: Ctx) => queueMessage({ prisma: ctx.prisma, user: ctx.user, input: args.input }),
  },
};
