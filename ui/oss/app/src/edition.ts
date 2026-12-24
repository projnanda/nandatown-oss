/**
 * The OSS edition plus one Nandatown layer: GitHub sign-in on /login, so people can try the demo without being given
 * a password, and the Town (issue #12) in the sidebar's Observe group. This file is in `.sync-manifest`: keep every
 * NANDA addition inside the one `nandatown` layer (docs/NANDA_PORT.md, "Hooks in synced files").
 */
import { Castle } from 'lucide-react'
import { OSS, type Edition } from '@nasiko/app-core/edition/edition'
import { copy as townCopy } from '@nasiko/features/nanda/town/copy'
import { GithubSignIn } from './GithubSignIn'

export const edition: Edition = {
  ...OSS,
  layers: [
    {
      id: 'nandatown',
      slots: { loginMethods: GithubSignIn },
      nav: [
        {
          op: 'append',
          group: 'observe',
          items: [
            { to: '/town', label: townCopy.nav, icon: Castle, group: 'observe', shared: false },
          ],
        },
      ],
    },
  ],
}
