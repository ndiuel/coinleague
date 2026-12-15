/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/coinleague_escrow.json`.
 */
export type CoinleagueEscrow = {
  "address": "G3RkbRH4dmZ2cDRij2vgWSLHTYNmdmLvkSqCUjBuHHF",
  "metadata": {
    "name": "coinleagueEscrow",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "CoinLeague USDC entry-fee escrow, settlement and prize claims on Solana Devnet"
  },
  "instructions": [
    {
      "name": "cancelLeague",
      "docs": [
        "Authority cancels a league that has not been settled. Refunds become pull-based."
      ],
      "discriminator": [
        64,
        102,
        88,
        102,
        21,
        206,
        58,
        170
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "league"
          ]
        },
        {
          "name": "league",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  103,
                  117,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "leagueId"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "leagueId",
          "type": "string"
        }
      ]
    },
    {
      "name": "claimPrize",
      "docs": [
        "A winner claims their allocation from the vault. One claim per winner."
      ],
      "discriminator": [
        157,
        233,
        139,
        121,
        246,
        62,
        234,
        235
      ],
      "accounts": [
        {
          "name": "league",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  103,
                  117,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "leagueId"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "league"
              }
            ]
          }
        },
        {
          "name": "winner",
          "writable": true,
          "signer": true
        },
        {
          "name": "winnerTokenAccount",
          "writable": true
        },
        {
          "name": "payment"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "leagueId",
          "type": "string"
        }
      ]
    },
    {
      "name": "closeEntries",
      "docs": [
        "Authority closes entries. Also enforced automatically by entry_deadline."
      ],
      "discriminator": [
        253,
        235,
        184,
        82,
        7,
        50,
        8,
        208
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "league"
          ]
        },
        {
          "name": "league",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  103,
                  117,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "leagueId"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "leagueId",
          "type": "string"
        }
      ]
    },
    {
      "name": "initializeLeague",
      "docs": [
        "Create a league escrow and its PDA-owned USDC vault.",
        "The backend settlement authority signs so no arbitrary treasury/fee can",
        "be configured by an untrusted caller."
      ],
      "discriminator": [
        222,
        3,
        239,
        48,
        195,
        8,
        143,
        93
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "league",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  103,
                  117,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "leagueId"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "league"
              }
            ]
          }
        },
        {
          "name": "usdcMint",
          "address": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "leagueId",
          "type": "string"
        },
        {
          "name": "entryFee",
          "type": "u64"
        },
        {
          "name": "platformFeeBps",
          "type": "u16"
        },
        {
          "name": "splitBps",
          "type": {
            "vec": "u16"
          }
        },
        {
          "name": "treasury",
          "type": "pubkey"
        },
        {
          "name": "entryDeadline",
          "type": "i64"
        }
      ]
    },
    {
      "name": "payEntry",
      "docs": [
        "A participant deposits the exact entry fee into the league vault.",
        "The ParticipantPayment PDA makes a second payment impossible."
      ],
      "discriminator": [
        187,
        10,
        90,
        67,
        83,
        172,
        196,
        207
      ],
      "accounts": [
        {
          "name": "league",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  103,
                  117,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "leagueId"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "league"
              }
            ]
          }
        },
        {
          "name": "participant",
          "writable": true,
          "signer": true
        },
        {
          "name": "participantTokenAccount",
          "writable": true
        },
        {
          "name": "payment",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  97,
                  121,
                  109,
                  101,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "league"
              },
              {
                "kind": "account",
                "path": "participant"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "leagueId",
          "type": "string"
        }
      ]
    },
    {
      "name": "refundEntry",
      "docs": [
        "A paid participant recovers their exact entry fee after cancellation."
      ],
      "discriminator": [
        214,
        5,
        136,
        23,
        253,
        7,
        230,
        81
      ],
      "accounts": [
        {
          "name": "league",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  103,
                  117,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "leagueId"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "league"
              }
            ]
          }
        },
        {
          "name": "participant",
          "writable": true,
          "signer": true
        },
        {
          "name": "participantTokenAccount",
          "writable": true
        },
        {
          "name": "payment",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "leagueId",
          "type": "string"
        }
      ]
    },
    {
      "name": "settleLeague",
      "docs": [
        "Authority settles the league with the ordered winners and allocations.",
        "The program recomputes the exact integer allocations from the net pool",
        "and the snapshotted split, rejects mismatches, pays the platform fee,",
        "and locks the remaining net pool for winner claims."
      ],
      "discriminator": [
        6,
        184,
        50,
        177,
        242,
        79,
        74,
        141
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "league"
          ]
        },
        {
          "name": "league",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  103,
                  117,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "leagueId"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "league"
              }
            ]
          }
        },
        {
          "name": "treasuryTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "leagueId",
          "type": "string"
        },
        {
          "name": "winners",
          "type": {
            "vec": "pubkey"
          }
        },
        {
          "name": "allocations",
          "type": {
            "vec": "u64"
          }
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "leagueEscrow",
      "discriminator": [
        64,
        199,
        241,
        51,
        71,
        53,
        3,
        188
      ]
    },
    {
      "name": "participantPayment",
      "discriminator": [
        59,
        239,
        195,
        50,
        153,
        162,
        119,
        0
      ]
    }
  ],
  "events": [
    {
      "name": "entriesClosed",
      "discriminator": [
        126,
        73,
        189,
        99,
        230,
        33,
        180,
        60
      ]
    },
    {
      "name": "entryPaid",
      "discriminator": [
        198,
        186,
        60,
        56,
        57,
        90,
        51,
        170
      ]
    },
    {
      "name": "entryRefunded",
      "discriminator": [
        34,
        82,
        130,
        116,
        93,
        139,
        188,
        234
      ]
    },
    {
      "name": "leagueCancelled",
      "discriminator": [
        233,
        183,
        213,
        189,
        51,
        243,
        97,
        150
      ]
    },
    {
      "name": "leagueInitialized",
      "discriminator": [
        145,
        253,
        87,
        173,
        240,
        61,
        239,
        87
      ]
    },
    {
      "name": "leagueSettled",
      "discriminator": [
        150,
        29,
        161,
        106,
        89,
        119,
        87,
        228
      ]
    },
    {
      "name": "prizeClaimed",
      "discriminator": [
        213,
        150,
        192,
        76,
        199,
        33,
        212,
        38
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "invalidLeagueId",
      "msg": "Invalid league id."
    },
    {
      "code": 6001,
      "name": "invalidEntryFee",
      "msg": "Entry fee must be greater than zero."
    },
    {
      "code": 6002,
      "name": "invalidFee",
      "msg": "Platform fee is out of range."
    },
    {
      "code": 6003,
      "name": "invalidSplit",
      "msg": "Unsupported prize split."
    },
    {
      "code": 6004,
      "name": "invalidTreasury",
      "msg": "Invalid treasury wallet."
    },
    {
      "code": 6005,
      "name": "invalidDeadline",
      "msg": "Invalid entry deadline."
    },
    {
      "code": 6006,
      "name": "leagueMismatch",
      "msg": "The league does not match this escrow."
    },
    {
      "code": 6007,
      "name": "leagueClosed",
      "msg": "This league is closed."
    },
    {
      "code": 6008,
      "name": "entryClosed",
      "msg": "Entries are closed."
    },
    {
      "code": 6009,
      "name": "alreadySettled",
      "msg": "The league has already been settled."
    },
    {
      "code": 6010,
      "name": "leagueCancelled",
      "msg": "The league has been cancelled."
    },
    {
      "code": 6011,
      "name": "notSettled",
      "msg": "The league has not been settled."
    },
    {
      "code": 6012,
      "name": "notCancelled",
      "msg": "The league has not been cancelled."
    },
    {
      "code": 6013,
      "name": "alreadyCancelled",
      "msg": "The league is already cancelled."
    },
    {
      "code": 6014,
      "name": "unauthorized",
      "msg": "Only the settlement authority can perform this action."
    },
    {
      "code": 6015,
      "name": "invalidAllocation",
      "msg": "Invalid winner or allocation list."
    },
    {
      "code": 6016,
      "name": "noWinners",
      "msg": "No winners supplied."
    },
    {
      "code": 6017,
      "name": "duplicateWinner",
      "msg": "Duplicate winner."
    },
    {
      "code": 6018,
      "name": "invalidPaymentAccount",
      "msg": "Winner is not a valid paid participant."
    },
    {
      "code": 6019,
      "name": "vaultMismatch",
      "msg": "Vault balance does not match the recorded pool."
    },
    {
      "code": 6020,
      "name": "notAWinner",
      "msg": "Caller is not a winner in this league."
    },
    {
      "code": 6021,
      "name": "alreadyClaimed",
      "msg": "Prize has already been claimed."
    },
    {
      "code": 6022,
      "name": "zeroPrize",
      "msg": "Prize amount is zero."
    },
    {
      "code": 6023,
      "name": "insufficientVault",
      "msg": "Insufficient vault balance."
    },
    {
      "code": 6024,
      "name": "invalidMint",
      "msg": "Token mint is not the canonical USDC mint."
    },
    {
      "code": 6025,
      "name": "mathOverflow",
      "msg": "Integer overflow."
    }
  ],
  "types": [
    {
      "name": "entriesClosed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "league",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "entryPaid",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "league",
            "type": "pubkey"
          },
          {
            "name": "participant",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "entryRefunded",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "league",
            "type": "pubkey"
          },
          {
            "name": "participant",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "leagueCancelled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "league",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "leagueEscrow",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "leagueId",
            "type": "string"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "usdcMint",
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "vaultBump",
            "type": "u8"
          },
          {
            "name": "entryFee",
            "type": "u64"
          },
          {
            "name": "platformFeeBps",
            "type": "u16"
          },
          {
            "name": "splitBps",
            "type": {
              "vec": "u16"
            }
          },
          {
            "name": "entryDeadline",
            "type": "i64"
          },
          {
            "name": "entriesClosed",
            "type": "bool"
          },
          {
            "name": "cancelled",
            "type": "bool"
          },
          {
            "name": "settled",
            "type": "bool"
          },
          {
            "name": "totalCollected",
            "type": "u64"
          },
          {
            "name": "totalRefunded",
            "type": "u64"
          },
          {
            "name": "platformFee",
            "type": "u64"
          },
          {
            "name": "netPool",
            "type": "u64"
          },
          {
            "name": "participantCount",
            "type": "u32"
          },
          {
            "name": "winners",
            "type": {
              "vec": "pubkey"
            }
          },
          {
            "name": "payouts",
            "type": {
              "vec": "u64"
            }
          },
          {
            "name": "claimed",
            "type": {
              "vec": "bool"
            }
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "settledAt",
            "type": "i64"
          },
          {
            "name": "cancelledAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "leagueInitialized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "league",
            "type": "pubkey"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "entryFee",
            "type": "u64"
          },
          {
            "name": "platformFeeBps",
            "type": "u16"
          },
          {
            "name": "splitBps",
            "type": {
              "vec": "u16"
            }
          },
          {
            "name": "entryDeadline",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "leagueSettled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "league",
            "type": "pubkey"
          },
          {
            "name": "grossPool",
            "type": "u64"
          },
          {
            "name": "platformFee",
            "type": "u64"
          },
          {
            "name": "netPool",
            "type": "u64"
          },
          {
            "name": "winners",
            "type": {
              "vec": "pubkey"
            }
          },
          {
            "name": "allocations",
            "type": {
              "vec": "u64"
            }
          }
        ]
      }
    },
    {
      "name": "participantPayment",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "league",
            "type": "pubkey"
          },
          {
            "name": "participant",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "refunded",
            "type": "bool"
          },
          {
            "name": "paidAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "prizeClaimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "league",
            "type": "pubkey"
          },
          {
            "name": "winner",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    }
  ]
};
