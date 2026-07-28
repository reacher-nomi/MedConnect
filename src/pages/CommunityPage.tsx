import React, { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Globe, Lock, MessageCircle, Pin, Plus, Search, Users } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Card';
import { Dialog, ConfirmDialog } from '../components/ui/Dialog';
import { CardSkeleton, EmptyState } from '../components/ui/DataStates';
import { useToast } from '../components/ui/Toast';
import { pluralise, relativeDay } from '../lib/dates';
import CommunityPost from '../components/community/CommunityPost';
import CreatePost from '../components/community/CreatePost';
import { CommunityHeader } from '../features/communities/CommunityHeader';
import { MembersPanel, RequestsPanel } from '../features/communities/MemberPanels';
import {
  useCommunities, useMyCommunities, useCommunityPosts, useCreateCommunity,
  useJoinCommunity, useLeaveCommunity, useCreatePost, useUpdatePost, useDeletePost,
  useAddComment, useToggleLike, useTogglePin, useModerateDeletePost,
} from '../features/communities/queries';

type Tab = 'feed' | 'members' | 'requests';

/**
 * Communities.
 *
 * Two views in one route: a directory when no id is given, and a group when
 * one is. The group view behaves like a real private group — non-members of a
 * private community see the description and a join button, never the posts.
 */
const CommunityPage: React.FC = () => {
  const { communityId } = useParams();
  const { user } = useAuth();
  const toast = useToast();

  const { data: communities = [], isPending: loadingList } = useCommunities();
  const { data: myCommunities = [] } = useMyCommunities();
  const { data: feed, isPending: loadingFeed, error: feedError } = useCommunityPosts(communityId);

  const joinMutation = useJoinCommunity();
  const leaveMutation = useLeaveCommunity();
  const createCommunity = useCreateCommunity();
  const createPost = useCreatePost(communityId ?? '');
  const updatePost = useUpdatePost(communityId ?? '');
  const deletePost = useDeletePost(communityId ?? '');
  const addComment = useAddComment(communityId ?? '');
  const toggleLike = useToggleLike(communityId ?? '');
  const togglePin = useTogglePin(communityId ?? '');
  const moderateDelete = useModerateDeletePost(communityId ?? '');

  const [tab, setTab] = useState<Tab>('feed');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [showCreate, setShowCreate] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [form, setForm] = useState({
    name: '', description: '', category: 'Cancer Support', isPrivate: true, tags: '',
  });
  const [createError, setCreateError] = useState('');

  const community = communityId
    ? communities.find((c) => c.id === String(communityId))
    : undefined;

  const memberIds = useMemo(
    () => new Set(myCommunities.map((c) => c.id)),
    [myCommunities],
  );

  /* ===================================================== group view */

  if (communityId) {
    if (loadingList && !community) {
      return <div className="mx-auto max-w-3xl px-4 py-8"><CardSkeleton rows={4} /></div>;
    }
    if (!community) {
      return (
        <div className="mx-auto max-w-3xl px-4 py-16">
          <EmptyState
            icon={Users}
            title="Community not found"
            description="It may have been removed, or the link is wrong."
            action={<Link to="/community"><Button variant="secondary">Back to communities</Button></Link>}
          />
        </div>
      );
    }

    // A 403 from the posts endpoint is the signal that this is a private group
    // we're not in — not an error to apologise for.
    const locked = !!feedError;
    const posts = feed?.posts ?? [];
    const canPost = feed?.canPost ?? false;

    return (
      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
        <Link
          to="/community"
          className="mb-4 inline-flex items-center gap-1.5 text-footnote font-medium text-fg-muted hover:text-fg-default"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All communities
        </Link>

        <CommunityHeader
          community={community}
          tab={tab}
          onTabChange={setTab}
          joining={joinMutation.isPending}
          onJoin={async (message) => {
            try {
              const res = await joinMutation.mutateAsync({ communityId: community.id, message });
              toast.success(
                res.status === 'pending' ? 'Request sent' : `Joined ${community.name}`,
                res.status === 'pending' ? 'A moderator will review it shortly.' : undefined,
              );
            } catch (err) {
              toast.error('Could not join', err instanceof Error ? err.message : undefined);
            }
          }}
          onLeave={() => setConfirmLeave(true)}
        />

        <div className="mt-5">
          {tab === 'requests' && <RequestsPanel communityId={community.id} />}

          {tab === 'members' && (
            <MembersPanel communityId={community.id} canModerate={community.canModerate} />
          )}

          {tab === 'feed' && (
            locked ? (
              // The locked preview. Shows what the group is about and nothing
              // that was written inside it.
              <div className="rounded-card border border-line bg-surface-1 p-10 text-center">
                <Lock className="mx-auto h-9 w-9 text-fg-subtle" aria-hidden="true" />
                <p className="mt-3 text-body font-medium text-fg-default">
                  This group&apos;s posts are private
                </p>
                <p className="mx-auto mt-1.5 max-w-sm text-footnote text-fg-muted">
                  Only approved members can read the discussion. Everything shared here stays
                  inside the group.
                </p>
              </div>
            ) : loadingFeed ? (
              <div className="space-y-4">
                <CardSkeleton rows={3} />
                <CardSkeleton rows={2} />
              </div>
            ) : (
              <div className="space-y-4">
                {canPost ? (
                  <CreatePost
                    onSubmit={async (content, attachments) => {
                      await createPost.mutateAsync({ content, attachments });
                    }}
                    placeholder={`Share something with ${community.name}…`}
                  />
                ) : (
                  <div className="rounded-card border border-line bg-surface-1 px-5 py-4 text-footnote text-fg-muted">
                    Join this group to post and comment.
                  </div>
                )}

                {posts.length === 0 ? (
                  <div className="rounded-card border border-line bg-surface-1">
                    <EmptyState
                      icon={MessageCircle}
                      title="No posts yet"
                      description={canPost
                        ? 'Be the first to start a conversation here.'
                        : 'Members haven’t posted anything yet.'}
                    />
                  </div>
                ) : (
                  posts.map((post) => (
                    <div key={post.id} className="relative">
                      {post.isPinned && (
                        <span className="absolute right-4 top-4 z-10 inline-flex items-center gap-1 rounded-full bg-accent-50 px-2 py-0.5 text-caption font-medium text-accent-800">
                          <Pin className="h-3 w-3" aria-hidden="true" />
                          Pinned
                        </span>
                      )}
                      <CommunityPost
                        post={post}
                        isLiked={post.isLiked}
                        canModerate={community.canModerate}
                        onLike={async (id) => { await toggleLike.mutateAsync({ postId: id, isLiked: false }); }}
                        onUnlike={async (id) => { await toggleLike.mutateAsync({ postId: id, isLiked: true }); }}
                        onComment={async (id, content) => { await addComment.mutateAsync({ postId: id, content }); }}
                        onUpdate={async (id, content) => { await updatePost.mutateAsync({ postId: id, content }); }}
                        onDelete={async (id) => { await deletePost.mutateAsync(id); }}
                        onPin={async (id) => {
                          await togglePin.mutateAsync(id);
                          toast.success(post.isPinned ? 'Post unpinned' : 'Post pinned');
                        }}
                        onModerateDelete={async (id) => {
                          await moderateDelete.mutateAsync(id);
                          toast.success('Post removed');
                        }}
                      />
                    </div>
                  ))
                )}
              </div>
            )
          )}
        </div>

        <ConfirmDialog
          open={confirmLeave}
          onOpenChange={setConfirmLeave}
          title={`Leave ${community.name}?`}
          message={community.isPrivate
            ? 'You’ll lose access to the posts here and would need to request to join again.'
            : 'You can rejoin at any time.'}
          confirmLabel="Leave group"
          destructive
          pending={leaveMutation.isPending}
          onConfirm={async () => {
            try {
              await leaveMutation.mutateAsync(community.id);
              toast.success(`Left ${community.name}`);
            } finally {
              setConfirmLeave(false);
            }
          }}
        />
      </div>
    );
  }

  /* ================================================= directory view */

  const filtered = communities.filter((c) => {
    const q = query.toLowerCase();
    const matchesQuery = !q
      || c.name.toLowerCase().includes(q)
      || c.description.toLowerCase().includes(q);
    return matchesQuery && (category === 'All' || c.category === category);
  });

  const mine = filtered.filter((c) => memberIds.has(c.id));
  const discover = filtered.filter((c) => !memberIds.has(c.id));

  const CommunityCard = ({ c }: { c: (typeof communities)[number] }) => (
    <li>
      <Link
        to={`/community/${c.id}`}
        className="flex h-full flex-col rounded-card border border-line bg-surface-1 p-5 shadow-card transition-colors duration-DEFAULT hover:border-line-strong"
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-body font-medium text-fg-default">{c.name}</h3>
          {c.membershipStatus === 'active' && <Badge tone="success">Joined</Badge>}
          {c.membershipStatus === 'pending' && <Badge tone="warning">Requested</Badge>}
        </div>

        <p className="mt-1.5 flex items-center gap-1.5 text-caption text-fg-subtle">
          {c.isPrivate
            ? <><Lock className="h-3 w-3" aria-hidden="true" /> Private</>
            : <><Globe className="h-3 w-3" aria-hidden="true" /> Public</>}
          <span aria-hidden="true">·</span>
          {pluralise(c.memberCount, 'member')}
          {c.lastActivity && relativeDay(c.lastActivity) && (
            <>
              <span aria-hidden="true">·</span>
              active {relativeDay(c.lastActivity)!.toLowerCase()}
            </>
          )}
        </p>

        <p className="mt-3 line-clamp-2 text-footnote text-fg-muted">{c.description}</p>

        {c.canModerate && c.pendingCount > 0 && (
          <span className="mt-3 inline-flex w-fit items-center rounded-full bg-warning-tint px-2 py-0.5 text-caption font-medium text-warning-solid">
            {pluralise(c.pendingCount, 'request')} waiting
          </span>
        )}
      </Link>
    </li>
  );

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-display font-medium text-fg-default">Communities</h1>
          <p className="mt-1 text-body text-fg-muted">
            Private groups where people going through the same thing can talk.
          </p>
        </div>
        {/* Anyone can start a group — patients know best what support they need. */}
        <Button variant="primary" onClick={() => setShowCreate(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Create group
        </Button>
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search communities"
            aria-label="Search communities"
            className="h-10 w-full rounded-control border border-line-strong bg-surface-1 pl-9 pr-3 text-body"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Filter by category"
          className="h-10 rounded-control border border-line-strong bg-surface-1 px-3 text-body"
        >
          {['All', 'Cancer Support', 'Research', 'Treatment', 'Nutrition', 'Mental Health'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>

      {loadingList ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => <CardSkeleton key={i} rows={3} />)}
        </div>
      ) : (
        <>
          {mine.length > 0 && (
            <section className="mt-8">
              <h2 className="text-body font-medium text-fg-default">Your groups</h2>
              <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {mine.map((c) => <CommunityCard key={c.id} c={c} />)}
              </ul>
            </section>
          )}

          <section className="mt-8">
            <h2 className="text-body font-medium text-fg-default">
              {mine.length > 0 ? 'Discover' : 'All communities'}
            </h2>
            {discover.length === 0 ? (
              <div className="mt-3 rounded-card border border-line bg-surface-1">
                <EmptyState
                  icon={Users}
                  title={query ? 'No communities match that search' : 'No communities yet'}
                  description={query ? 'Try a different term or category.' : 'Create the first one.'}
                />
              </div>
            ) : (
              <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {discover.map((c) => <CommunityCard key={c.id} c={c} />)}
              </ul>
            )}
          </section>
        </>
      )}

      <Dialog
        open={showCreate}
        onOpenChange={setShowCreate}
        title="Create a community"
        description="Groups are a place for people with shared experience to talk."
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button variant="primary" form="create-community" type="submit"
              loading={createCommunity.isPending}>
              Create
            </Button>
          </>
        }
      >
        <form
          id="create-community"
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setCreateError('');
            try {
              await createCommunity.mutateAsync({
                name: form.name.trim(),
                description: form.description.trim(),
                category: form.category,
                is_private: form.isPrivate,
                tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
              });
              setShowCreate(false);
              setForm({ name: '', description: '', category: 'Cancer Support', isPrivate: true, tags: '' });
              toast.success('Community created');
            } catch (err) {
              setCreateError(err instanceof Error ? err.message : 'Could not create the community.');
            }
          }}
        >
          <div>
            <label htmlFor="c-name" className="block text-sm font-medium text-fg-muted">Name</label>
            <input
              id="c-name" required value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Lymphoma support — Bavaria"
              className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface-1 px-3 text-body"
            />
          </div>

          <div>
            <label htmlFor="c-desc" className="block text-sm font-medium text-fg-muted">Description</label>
            <textarea
              id="c-desc" required rows={3} value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Who this group is for and what people talk about here."
              className="mt-1 w-full rounded-control border border-line-strong bg-surface-1 px-3 py-2 text-body"
            />
          </div>

          <div>
            <label htmlFor="c-cat" className="block text-sm font-medium text-fg-muted">Category</label>
            <select
              id="c-cat" value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface-1 px-3 text-body"
            >
              {['Cancer Support', 'Research', 'Treatment', 'Nutrition', 'Mental Health'].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* Private is the default. For a health community that is the safer
              starting point — a group can always be opened up later, but a
              conversation that was public cannot be made private again. */}
          <fieldset className="rounded-control border border-line p-3">
            <legend className="px-1 text-sm font-medium text-fg-muted">Who can see posts</legend>
            <label className="flex cursor-pointer items-start gap-2.5 py-1.5">
              <input
                type="radio" name="privacy" checked={form.isPrivate}
                onChange={() => setForm({ ...form, isPrivate: true })} className="mt-1"
              />
              <span>
                <span className="block text-body text-fg-default">Private</span>
                <span className="block text-caption text-fg-subtle">
                  People request to join, and a moderator approves. Only members see posts.
                </span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2.5 py-1.5">
              <input
                type="radio" name="privacy" checked={!form.isPrivate}
                onChange={() => setForm({ ...form, isPrivate: false })} className="mt-1"
              />
              <span>
                <span className="block text-body text-fg-default">Public</span>
                <span className="block text-caption text-fg-subtle">
                  Anyone signed in can read posts and join instantly.
                </span>
              </span>
            </label>
          </fieldset>

          {createError && (
            <p role="alert" className="rounded-control bg-danger-tint px-3 py-2 text-sm text-danger-solid">
              {createError}
            </p>
          )}
        </form>
      </Dialog>
    </div>
  );
};

export default CommunityPage;
