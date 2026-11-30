# MCP Configuration Note

The `.kiro/settings/mcp.json` file should be manually created by the user with the following content:

```json
{
  "mcpServers": {
    "context7": {
      "command": "npx",
      "args": ["-y", "@upstash/context7-mcp@latest"],
      "autoApprove": ["resolve-library-id", "query-docs"]
    },
    "cloudflare": {
      "url": "https://mcp.cloudflare.com/mcp",
      "disabled": true
    }
  }
}
```

**Purpose:**
- `context7`: Provides live documentation for `@xyflow/react`, `partyserver`, `zod`, `fast-check`, and Cloudflare Durable Objects
- `cloudflare`: Pre-configured for Day 3 deployment inspection (currently disabled for offline Day 1 initialization)

**Why it couldn't be auto-created:**
Kiro protects the `.kiro/settings/` directory from direct file writes. Users should create this file manually or use Kiro's MCP configuration commands.
