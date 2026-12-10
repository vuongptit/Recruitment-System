package com.recruitment.auth.model;


public enum RefreshSessionRevocationReason {
  ROTATED,
  LOGOUT,
  REUSE_DETECTED,
  PASSWORD_RESET,
  ADMIN_LOCK,
  ACCESS_CHANGED,
  EXPIRED
}
