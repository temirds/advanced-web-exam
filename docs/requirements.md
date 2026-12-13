# Requirements

## Problem

City problems are reported by phone or chat. The resident gets no number, cannot see progress, and the service
cannot tell what is overdue or who is responsible. A web application fits: residents need no installation, staff
work from any computer or phone, and everyone sees the same current state.

## Users and stakeholders

- **Citizen**: wants to report quickly and know what happens next.
- **Staff member**: wants a queue of work and no duplicated effort.
- **Administrator**: assigns work, keeps categories and roles, watches the totals.
- **City administration** (stakeholder): wants response times it can report.

## User stories and acceptance criteria

| #   | Story                                         | Accepted when                                                                   | Test           |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------- | -------------- |
| 1   | As a citizen I create an account              | signs me in as `citizen`; repeated email 409; weak password or bad domain 400   | authentication |
| 2   | As a citizen I report a problem with a photo  | the request is `new` and shows the photo; bad fields or a non-image are refused | requests       |
| 3   | As a citizen I see only my requests           | another citizen gets 404 for my request, photo and comments                     | requests       |
| 9   | As a citizen I reopen a problem that returned | only the author; a rejection always carries a reason                            | workflow       |
| 4   | As a citizen I see progress without reloading | a status change appears on my open page                                         | browser test   |
| 5   | As staff I take a request                     | when two people take it at once, one succeeds and one gets 409                  | requests       |
| 6   | As staff I change the status of my request    | only allowed transitions succeed; each is recorded with actor and time          | requests       |
| 7   | As anyone I find a request                    | search, filters and pages return correct totals                                 | requests       |
| 8   | As an admin I manage categories and roles     | non-admins get 403; a hidden category cannot be used                            | administration |

## Non-functional requirements

- p95 of the request list under 200 ms with 100 000 requests and one client at a time. With 20 concurrent
  clients this is not met yet (see performance.md).
- Usable on a 390 px wide screen and with a keyboard only.
- Passwords are stored only as bcrypt hashes.
- One command starts the whole system.

## Success indicators

All are shown on the summary page. Targets are assumptions to confirm with a real service.

| Indicator                                    | Target            |
| -------------------------------------------- | ----------------- |
| Median time from report until work starts    | under 24 hours    |
| Average time until first resolution          | under 72 hours    |
| Requests unassigned after one day            | under 10 of open  |
| Requests open for more than 3 days (overdue) | under 15% of open |
