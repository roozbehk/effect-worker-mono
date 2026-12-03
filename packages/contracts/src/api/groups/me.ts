import { AppAccessSchema } from "@repo/domain"
import { Schema as S } from "effect"
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { Authorization } from "../security"
import { ReadErrors } from "./common"

export const MeSchema = S.Struct({
  user: S.Struct({ id: S.String, email: S.String }),
  app: S.Struct({ clientId: S.String, name: S.String }),
  agency: S.Struct({ id: S.String, name: S.String }),
  role: S.Literals(["owner", "admin"]),
  /** `read`, or `read_write` to add and edit tasks too. */
  access: AppAccessSchema,
})
export type Me = typeof MeSchema.Type

export const MeGroup = HttpApiGroup.make("me")
  .add(HttpApiEndpoint.get("get", "/me", { success: MeSchema, error: ReadErrors }))
  .middleware(Authorization)
