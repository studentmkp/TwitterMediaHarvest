import { SolutionQuota } from '#domain/entities/solutionQuota'
import TweetSolutionQuotaChanged from '#domain/events/TweetSolutionQuotaChanged'
import TweetSolutionQuotaInsufficient from '#domain/events/TweetSolutionQuotaInsufficient'
import type { IGraphQLContractRepository } from '#domain/repositories/graphqlContract'
import { ISolutionQuotaRepository } from '#domain/repositories/solutionQuota'
import { ITwitterTokenRepository } from '#domain/repositories/twitterToken'
import {
  InsufficientQuota,
  NoValidSolutionToken,
  TransactionIdProvider,
  TweetIsNotFound,
} from '#domain/useCases/fetchTweetSolution'
import { GraphQLContract } from '#domain/valueObjects/graphqlContract'
import { ResettableQuota } from '#domain/valueObjects/resettableQuota'
import { TwitterToken } from '#domain/valueObjects/twitterToken'
import FetchTweetSolutionId from '#enums/FetchTweetSolution'
import { GraphQLOperation } from '#enums/graphqlOperation'
import { LocalGraphQLContractRepository } from '#infra/repositories/graphqlContract'
import { ApiClient, type FetchTweetCommand, FetchTweetError } from '#libs/XApi'
import { MockSolutionQuotaRepository } from '#mocks/repositories/solutionQuota'
import { MockXTokenRepository } from '#mocks/repositories/xToken'
import { InMemoryStorageProxy } from '#mocks/storageProxy'
import type { GraphQLContractCollection } from '#schema'
import { toErrorResult, toSuccessResult } from '#utils/result'
import { generateTweet } from '#utils/test/tweet'
import { NativeFetchTweetSolution } from './nativeFetchTweetSolution'
import { faker } from '@faker-js/faker'

describe('NativeFetchTweetSolution', () => {
  const csrfToken = new TwitterToken({ name: 'ct0', value: 'csrf' })
  let solutionQuotaRepo: ISolutionQuotaRepository
  let xTokenRepo: ITwitterTokenRepository
  let xApiClient: ApiClient
  let solution: NativeFetchTweetSolution
  const transactionIdProvider: TransactionIdProvider = async (
    _path,
    _medthod
  ) => toSuccessResult('')

  beforeEach(() => {
    solutionQuotaRepo = jest.mocked(new MockSolutionQuotaRepository())
    xTokenRepo = jest.mocked(new MockXTokenRepository())
    xApiClient = jest.mocked(new ApiClient())

    solution = new NativeFetchTweetSolution(
      { solutionQuotaRepo, xTokenRepo, xApiClient },
      { quotaThreshold: 10, reservedQuota: 20 }
    )
  })

  describe('process', () => {
    it('should return error when no tokens available', async () => {
      jest.spyOn(xTokenRepo, 'getCsrfToken').mockResolvedValue(undefined)
      jest.spyOn(xTokenRepo, 'getGuestToken').mockResolvedValue(undefined)

      const result = await solution.process({
        tweetId: '123',
        transactionIdProvider: transactionIdProvider,
      })

      expect(result.error).toBeInstanceOf(NoValidSolutionToken)
    })

    it('should return insufficient quota error when quota is below reserved quota', async () => {
      jest.spyOn(xTokenRepo, 'getByName').mockResolvedValue(csrfToken)
      jest.spyOn(solutionQuotaRepo, 'get').mockResolvedValue(
        SolutionQuota.create(FetchTweetSolutionId.Native, {
          quota: new ResettableQuota({
            quota: 5,
            resetAt: faker.date.future(),
          }),
          isRealtime: false,
        })
      )

      const result = await solution.process({
        tweetId: '123',
        transactionIdProvider: transactionIdProvider,
      })

      expect(result.error).toBeInstanceOf(InsufficientQuota)
    })

    it('should not return insufficient quota error when quota is below reserved quota but it was reset', async () => {
      jest.spyOn(xTokenRepo, 'getCsrfToken').mockResolvedValue(csrfToken)
      jest.spyOn(xTokenRepo, 'getGuestToken').mockResolvedValue(undefined)
      jest.spyOn(solutionQuotaRepo, 'get').mockResolvedValue(
        SolutionQuota.create(FetchTweetSolutionId.Native, {
          quota: new ResettableQuota({
            quota: 5,
            resetAt: faker.date.past(),
          }),
          isRealtime: false,
        })
      )
      jest.spyOn(xApiClient, 'exec').mockResolvedValueOnce(
        toSuccessResult({
          tweetResult: toSuccessResult(generateTweet()),
          $metadata: {
            remainingQuota: 5,
            quotaResetTime: new Date(),
          },
        })
      )

      const result = await solution.process({
        tweetId: '123',
        transactionIdProvider: transactionIdProvider,
      })

      expect(result.error).toBeUndefined()
      expect(result.value).toBeDefined()
    })

    it('should emit quota changed event when valid quota metadata received', async () => {
      jest.spyOn(xTokenRepo, 'getCsrfToken').mockResolvedValue(csrfToken)
      jest.spyOn(xTokenRepo, 'getGuestToken').mockResolvedValue(csrfToken)
      jest
        .spyOn(xApiClient, 'exec')
        // The guest command should be failed first.
        .mockResolvedValueOnce(toErrorResult(new Error('Ignore')))
        .mockResolvedValueOnce(
          toSuccessResult({
            tweetResult: toSuccessResult(generateTweet()),
            $metadata: {
              remainingQuota: 20,
              quotaResetTime: new Date(),
            },
          })
        )

      await solution.process({
        tweetId: '123',
        transactionIdProvider: transactionIdProvider,
      })

      expect(solution.events).toContainEqual(
        expect.any(TweetSolutionQuotaChanged)
      )
    })

    it('should emit quota insufficient event when quota is low', async () => {
      jest.spyOn(xTokenRepo, 'getByName').mockResolvedValue(csrfToken)
      jest
        .spyOn(xApiClient, 'exec') // The guest command should be failed first.
        .mockResolvedValueOnce(toErrorResult(new Error('Ignore')))
        .mockResolvedValueOnce(
          toSuccessResult({
            tweetResult: toSuccessResult(generateTweet()),
            $metadata: {
              remainingQuota: 30,
              quotaResetTime: new Date(),
            },
          })
        )

      await solution.process({
        tweetId: '123',
        transactionIdProvider: transactionIdProvider,
      })

      expect(solution.events).toContainEqual(
        expect.any(TweetSolutionQuotaInsufficient)
      )
    })

    it('should return tweet not found for 404 errors', async () => {
      jest.spyOn(xTokenRepo, 'getByName').mockResolvedValue(csrfToken)
      jest
        .spyOn(xApiClient, 'exec')
        .mockResolvedValueOnce(
          toErrorResult(new FetchTweetError('Not Found', 404))
        )

      const result = await solution.process({
        tweetId: '123',
        transactionIdProvider: transactionIdProvider,
      })

      expect(result.error).toBeInstanceOf(TweetIsNotFound)
    })

    describe('dynamic GraphQL contract lifecycle', () => {
      let contractRepo: IGraphQLContractRepository
      let contractSolution: NativeFetchTweetSolution

      beforeEach(() => {
        contractRepo = new LocalGraphQLContractRepository(
          new InMemoryStorageProxy<GraphQLContractCollection>()
        )
        contractSolution = new NativeFetchTweetSolution(
          {
            solutionQuotaRepo,
            xTokenRepo,
            xApiClient,
            graphqlContractRepo: contractRepo,
          },
          { quotaThreshold: 10, reservedQuota: 20 }
        )
      })

      it('injects learned dynamic contract into TweetResultByRestId and TweetDetail commands', async () => {
        await contractRepo.save(
          GraphQLContract.create({
            operationName: GraphQLOperation.TweetDetail,
            queryId: 'learned-detail-qid',
            features: { dynamic_feat: true },
            fieldToggles: { dynamic_toggle: false },
            capturedAt: new Date(),
          })
        )

        jest.spyOn(xTokenRepo, 'getCsrfToken').mockResolvedValue(csrfToken)
        jest.spyOn(xTokenRepo, 'getGuestToken').mockResolvedValue(undefined)

        const executedContracts: Array<
          FetchTweetCommand['config']['contract']
        > = []

        jest.spyOn(xApiClient, 'exec').mockImplementation(async cmd => {
          const fetchCmd = cmd as FetchTweetCommand
          executedContracts.push(fetchCmd.config.contract)
          if (executedContracts.length === 1) {
            return toErrorResult(new Error('guest path fail'))
          }
          return toSuccessResult({
            tweetResult: toSuccessResult(generateTweet()),
            $metadata: { httpStatusCode: 200 },
          })
        })

        const result = await contractSolution.process({
          tweetId: '123',
          transactionIdProvider,
        })

        expect(result.error).toBeUndefined()
        expect(executedContracts[0]).toBeUndefined()
        expect(executedContracts[1]).toEqual({
          queryId: 'learned-detail-qid',
          features: { dynamic_feat: true },
          fieldToggles: { dynamic_toggle: false },
        })
      })

      it.each([400, 404])(
        'invalidates dynamic contract on HTTP %i and retries once with static default',
        async statusCode => {
          await contractRepo.save(
            GraphQLContract.create({
              operationName: GraphQLOperation.TweetDetail,
              queryId: 'stale-detail-qid',
              features: { stale_feat: true },
              capturedAt: new Date(),
            })
          )
          const invalidateSpy = jest.spyOn(contractRepo, 'invalidate')
          jest.spyOn(xTokenRepo, 'getCsrfToken').mockResolvedValue(csrfToken)
          jest.spyOn(xTokenRepo, 'getGuestToken').mockResolvedValue(undefined)

          const executedContracts: Array<
            FetchTweetCommand['config']['contract']
          > = []
          const expectedTweet = generateTweet()

          jest.spyOn(xApiClient, 'exec').mockImplementation(async cmd => {
            const fetchCmd = cmd as FetchTweetCommand
            executedContracts.push(fetchCmd.config.contract)
            // 1st call: RestIdFetchTweetCommand (no contract) fails
            if (executedContracts.length === 1) {
              return toErrorResult(new Error('guest fail'))
            }
            // 2nd call: LatestFetchTweetCommand with dynamic contract returns 400/404
            if (executedContracts.length === 2) {
              return toSuccessResult({
                tweetResult: toErrorResult(
                  new FetchTweetError('Failed to fetch tweet', statusCode)
                ),
                $metadata: { httpStatusCode: statusCode },
              })
            }
            // 3rd call: LatestFetchTweetCommand static fallback succeeds
            return toSuccessResult({
              tweetResult: toSuccessResult(expectedTweet),
              $metadata: { httpStatusCode: 200 },
            })
          })

          const result = await contractSolution.process({
            tweetId: '123',
            transactionIdProvider,
          })

          expect(result.value).toBe(expectedTweet)
          expect(invalidateSpy).toHaveBeenCalledWith(
            GraphQLOperation.TweetDetail,
            'stale-detail-qid'
          )
          expect(executedContracts[1]?.queryId).toBe('stale-detail-qid')
          expect(executedContracts[2]).toBeUndefined()
          await expect(
            contractRepo.get(GraphQLOperation.TweetDetail)
          ).resolves.toBeUndefined()
        }
      )

      it.each([429, 500])(
        'does not invalidate valid dynamic contract on HTTP %i',
        async statusCode => {
          await contractRepo.save(
            GraphQLContract.create({
              operationName: GraphQLOperation.TweetDetail,
              queryId: 'valid-detail-qid',
              features: { ok_feat: true },
              capturedAt: new Date(),
            })
          )
          const invalidateSpy = jest.spyOn(contractRepo, 'invalidate')
          jest.spyOn(xTokenRepo, 'getCsrfToken').mockResolvedValue(csrfToken)
          jest.spyOn(xTokenRepo, 'getGuestToken').mockResolvedValue(undefined)

          jest.spyOn(xApiClient, 'exec').mockResolvedValue(
            toSuccessResult({
              tweetResult: toErrorResult(
                new FetchTweetError('Rate limit or server error', statusCode)
              ),
              $metadata: { httpStatusCode: statusCode },
            })
          )

          await contractSolution.process({
            tweetId: '123',
            transactionIdProvider,
          })

          expect(invalidateSpy).not.toHaveBeenCalled()
          await expect(
            contractRepo.get(GraphQLOperation.TweetDetail)
          ).resolves.toBeDefined()
        }
      )
    })
  })
})
