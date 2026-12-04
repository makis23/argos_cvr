// apps/server/src/modules/checks/checks/missing-negative-lists-microsoft/services/campaign-management.ts
//
// The one Campaign Management v13 read this check makes per account: GetSharedEntities for the
// account's negative keyword lists.
//
// Contract (CampaignManagementService.svc?singleWsdl, verified 9 October 2026):
//   GetSharedEntitiesRequest = SharedEntityType, then the optional SharedEntityScope.
// Element order is load-bearing in WCF, so the two stay in that order.
//
// SharedEntityScope is omitted, which means Account. The alternative is Customer, for lists held
// at the manager rather than on the account. Measured 9 October 2026 across all 15 in-scope
// accounts: no account holds a customer-scoped list that the account-scoped call misses, so
// omitting it costs nothing. If that changes, this is where the second call goes.
//
// The shared-entity operations fault with 1029 CampaignServiceCustomerIdHasToBeSpecified unless
// the CustomerId header is sent, so it goes with the request.
//
// A SharedEntity is flat — AssociationCount, ForwardCompatibilityMap, Id, Name, Type — with no
// nested element repeating those names, so the shared first-match xmlText is correct here. (It is
// not correct for AssetGroup or AdExtensionAssociation, which nest their own Id and status.)
//
// microsoftAdsSoap throws on faults and PartialErrors, so a failed call fails the run and closes
// nothing.

import type { MicrosoftNegativeList } from '@argos/types';
import env from '../../../../../config/env';
import { microsoftAdsSoap, xmlElements, xmlText } from '../../../services/microsoft-ads';

/** Every negative keyword list on the account, in the order Microsoft returns them. */
export async function negativeLists(
  accountId: string,
  accessToken: string,
): Promise<MicrosoftNegativeList[]> {
  const text = await microsoftAdsSoap({
    service: 'campaign_management',
    action: 'GetSharedEntities',
    accountId,
    customerId: env.BING_ADS_CUSTOMER_ID,
    accessToken,
    body: '<SharedEntityType>NegativeKeywordList</SharedEntityType>',
  });

  return xmlElements(text, 'SharedEntity')
    .map((block) => {
      const name = xmlText(block, 'Name');
      if (name === null) return null;
      const count = xmlText(block, 'AssociationCount');
      return { name, associations: count !== null && /^\d+$/.test(count) ? Number(count) : null };
    })
    .filter((list): list is MicrosoftNegativeList => list !== null);
}
