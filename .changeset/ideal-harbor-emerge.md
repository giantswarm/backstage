---
'@giantswarm/backstage-plugin-gs': patch
'@giantswarm/backstage-plugin-cluster-manager': patch
---

A Platform cluster page whose cluster is being created says so as good news, without Try again, which only a failed install keeps. The create-cluster form names the providers (AWS, EKS, Azure, …), lists only the releases it can create, links the chosen release's notes and spaces its rows further apart; its review says what it creates in a sentence and lists the objects one per row with a mark for each action.
