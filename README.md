Jira Pie Gadget (Forge)

Setup

1. Install the Atlassian Forge CLI.
2. From this folder, run:

```
forge register
forge deploy --environment development --no-interactive
forge install --product jira --site <your-site>.atlassian.net --environment development --no-interactive
```

3. In Jira, add the dashboard gadget "Jira Pie Gadget" to a dashboard.

Usage

- Choose a Saved Filter.
- Pick Y axis (group by) from any exposed field.
- Choose X axis operation: Count, Sum, or Average. If Sum/Average, select a numeric field.
- The donut chart updates automatically.

Notes

- Max results set to 1000 for performance; tune in backend `aggregate`.
- Requires scopes: `read:jira-work`, `read:jira-user`.


