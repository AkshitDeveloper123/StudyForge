import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { requireAuth, signAccessToken, type AuthenticatedRequest } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { User } from "../models/User.js";
import { UserLearningPreferences } from "../models/UserLearningPreferences.js";
import { AppError } from "../utils/errors.js";

export const authRouter = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
  email: z.string().trim().email("Enter a valid email address").toLowerCase(),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").toLowerCase(),
  password: z.string().min(1, "Password is required"),
});

authRouter.post("/register", validateBody(registerSchema), async (req, res, next) => {
  try {
    const { name, email, password } = req.body as z.infer<typeof registerSchema>;

    const existing = await User.findOne({ email }).lean();
    if (existing) {
      throw new AppError("An account with this email already exists.", 409, "EMAIL_IN_USE");
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({
      name,
      email,
      passwordHash,
      role: "student",
      lastLoginAt: new Date(),
    });

    const preferences = await UserLearningPreferences.create({
      userId: user._id,
    });

    const authUser = {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role,
    };

    const token = signAccessToken(authUser);

    res.status(201).json({
      token,
      user: authUser,
      preferences,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/login", validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const user = await User.findOne({ email }).select("+passwordHash");

    if (!user) {
      throw new AppError("Invalid email or password.", 401, "INVALID_CREDENTIALS");
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new AppError("Invalid email or password.", 401, "INVALID_CREDENTIALS");
    }

    user.lastLoginAt = new Date();
    await user.save();

    let preferences = await UserLearningPreferences.findOne({ userId: user._id });
    if (!preferences) {
      preferences = await UserLearningPreferences.create({ userId: user._id });
    }

    const authUser = {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role,
    };
    const token = signAccessToken(authUser);

    res.json({
      token,
      user: authUser,
      preferences,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/logout", requireAuth, (_req, res) => {
  res.json({ ok: true, message: "Logged out." });
});

authRouter.get("/me", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await User.findById(req.user!.id).lean();
    if (!user) {
      throw new AppError("User account not found.", 404, "USER_NOT_FOUND");
    }

    const preferences = await UserLearningPreferences.findOne({
      userId: req.user!.id,
    }).lean();

    res.json({
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
      },
      preferences,
    });
  } catch (err) {
    next(err);
  }
});
