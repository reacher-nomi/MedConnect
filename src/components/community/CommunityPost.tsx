import React, { useState } from 'react';
import { Heart, MessageCircle, Share, MoreHorizontal, Send, User, Edit, Pin, Trash2, X, Check } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ConfirmDialog } from '../ui/Dialog';

interface CommunityPostProps {
  post: {
    id: string;
    authorName: string;
    authorType: 'patient' | 'researcher';
    content: string;
    attachments?: Array<{
      id: string;
      name: string;
      type: string;
      url: string;
    }>;
    /**
     * The API returns a like COUNT. This used to be typed as `string[]` and
     * DataContext fabricated an array of that length just to call `.length`
     * on it — allocating N throwaway strings per post to render one number.
     */
    likeCount: number;
    comments: Array<{
      id: string;
      authorName: string;
      authorType: 'patient' | 'researcher';
      authorAvatar?: string | null;
      content: string;
      createdAt: string;
    }>;
    createdAt: string;
    isPinned?: boolean;
    authorAvatar?: string | null;
  };
  onLike: (postId: string) => Promise<void>;
  onUnlike: (postId: string) => Promise<void>;
  onComment: (postId: string, content: string) => Promise<void>;
  onUpdate?: (postId: string, content: string) => Promise<void>;
  onDelete?: (postId: string) => Promise<void>;
  isLiked: boolean;
  /** Moderators can act on ANY post, not just their own. */
  canModerate?: boolean;
  onPin?: (postId: string) => Promise<void>;
  onModerateDelete?: (postId: string) => Promise<void>;
}

const CommunityPost: React.FC<CommunityPostProps> = ({
  post,
  onLike,
  onUnlike,
  onComment,
  onUpdate,
  onDelete,
  isLiked,
  canModerate = false,
  onPin,
  onModerateDelete,
}) => {
  const { user } = useAuth();
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(post.content);
  const [showMenu, setShowMenu] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const handleLike = async () => {
    if (isLiked) {
      await onUnlike(post.id);
    } else {
      await onLike(post.id);
    }
  };

  const handleComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;

    setIsSubmitting(true);
    try {
      await onComment(post.id, commentText);
      setCommentText('');
    } catch (error) {
      console.error('Failed to add comment:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEdit = async () => {
    if (!onUpdate || !editText.trim()) return;
    
    setIsSubmitting(true);
    try {
      await onUpdate(post.id, editText);
      setIsEditing(false);
    } catch (error) {
      console.error('Failed to update post:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!onDelete) return;
    setIsSubmitting(true);
    try {
      await onDelete(post.id);
    } catch (error) {
      console.error('Failed to delete post:', error);
    } finally {
      setIsSubmitting(false);
      setConfirmingDelete(false);
    }
  };

  // `user.fullName` never existed on the User type, so this comparison was
  // always against `undefined` and "own post" controls never appeared.
  // Build the display name from the fields the API actually returns.
  const currentUserName = user
    ? `${user.firstName} ${user.lastName}`.trim() || user.username
    : null;
  const isOwnPost = !!currentUserName && post.authorName === currentUserName;

  const formatTimeAgo = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (diffInSeconds < 60) return 'Just now';
    if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)}m ago`;
    if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)}h ago`;
    if (diffInSeconds < 2592000) return `${Math.floor(diffInSeconds / 86400)}d ago`;
    return date.toLocaleDateString();
  };

  /**
   * Avatar with a real fallback chain: uploaded picture -> initials.
   *
   * The previous version rendered a hardcoded emoji for every author and the
   * API never sent a picture at all, so an uploaded profile photo showed on
   * the profile page and nowhere else.
   */
  const Avatar = ({
    name, url, size = 40,
  }: { name: string; url?: string | null; size?: number }) => {
    const [failed, setFailed] = useState(false);
    const initials = name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();

    if (url && !failed) {
      return (
        <img
          src={url}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          // A deleted or unreachable file must not leave a broken-image icon.
          onError={() => setFailed(true)}
          className="shrink-0 rounded-full object-cover bg-surface-3"
          style={{ width: size, height: size }}
        />
      );
    }
    return (
      <span
        aria-hidden="true"
        className="flex shrink-0 items-center justify-center rounded-full bg-accent-50 font-medium text-accent-800"
        style={{ width: size, height: size, fontSize: size * 0.36 }}
      >
        {initials || '?'}
      </span>
    );
  };

  return (
    <div className="bg-surface-1 rounded-card shadow-card p-6 mb-4">
      {/* Post Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center space-x-3">
          <Avatar name={post.authorName} url={post.authorAvatar} size={40} />
          <div>
            <h4 className="font-semibold text-fg-default flex items-center">
              {post.authorName}
              <span className={`ml-2 px-2 py-1 text-xs rounded-full ${
                post.authorType === 'researcher' 
                  ? 'bg-success-tint text-success-solid' 
                  : 'bg-accent-50 text-accent-800'
              }`}>
                {post.authorType === 'researcher' ? 'Researcher' : 'Patient'}
              </span>
            </h4>
            <p className="text-sm text-fg-subtle">{formatTimeAgo(post.createdAt)}</p>
          </div>
        </div>
        {(isOwnPost || canModerate) && (
          <div className="relative">
            <button 
              onClick={() => setShowMenu(!showMenu)}
              className="text-fg-subtle hover:text-fg-muted"
            >
              <MoreHorizontal className="h-5 w-5" />
            </button>
            {showMenu && (
              <div className="absolute right-0 mt-2 w-52 bg-surface-1 rounded-control shadow-raised z-10 border border-line">
                <div className="py-1">
                  {isOwnPost && (
                    <button
                      onClick={() => {
                        setIsEditing(true);
                        setEditText(post.content);
                        setShowMenu(false);
                      }}
                      className="flex items-center w-full px-4 py-2 text-sm text-fg-muted hover:bg-surface-3"
                    >
                      <Edit className="h-4 w-4 mr-2" />
                      Edit post
                    </button>
                  )}

                  {canModerate && onPin && (
                    <button
                      onClick={() => { onPin(post.id); setShowMenu(false); }}
                      className="flex items-center w-full px-4 py-2 text-sm text-fg-muted hover:bg-surface-3"
                    >
                      <Pin className="h-4 w-4 mr-2" />
                      {post.isPinned ? 'Unpin post' : 'Pin post'}
                    </button>
                  )}

                  {!isOwnPost && canModerate && onModerateDelete && (
                    <button
                      onClick={() => { onModerateDelete(post.id); setShowMenu(false); }}
                      className="flex items-center w-full px-4 py-2 text-sm text-danger-solid hover:bg-danger-tint"
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      Remove as moderator
                    </button>
                  )}
                  {isOwnPost && (
                    <button
                      onClick={() => {
                        setConfirmingDelete(true);
                        setShowMenu(false);
                      }}
                      className="flex items-center w-full px-4 py-2 text-sm text-danger-solid hover:bg-danger-tint"
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      Delete post
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Post Content */}
      <div className="mb-4">
        {isEditing ? (
          <div className="space-y-3">
            <textarea
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              className="w-full px-3 py-2 border border-line-strong rounded-control focus:outline-none focus:ring-2 focus:ring-accent-600"
              rows={3}
              disabled={isSubmitting}
            />
            <div className="flex space-x-2">
              <button
                onClick={handleEdit}
                disabled={isSubmitting || !editText.trim()}
                className="px-3 py-1 bg-accent-600 text-fg-on-accent rounded-control hover:bg-accent-700 disabled:opacity-50 flex items-center space-x-1"
              >
                <Check className="h-4 w-4" />
                <span>Save</span>
              </button>
              <button
                onClick={() => {
                  setIsEditing(false);
                  setEditText(post.content);
                }}
                disabled={isSubmitting}
                className="px-3 py-1 bg-surface-3 text-fg-muted rounded-control hover:bg-surface-3 disabled:opacity-50 flex items-center space-x-1"
              >
                <X className="h-4 w-4" />
                <span>Cancel</span>
              </button>
            </div>
          </div>
        ) : (
          <p className="text-fg-muted whitespace-pre-wrap">{post.content}</p>
        )}
        
        {/* Attachments */}
        {post.attachments && post.attachments.length > 0 && (
          <div className="mt-3 space-y-3">
            {post.attachments.map((attachment) => {
              const isImage = (attachment.type || '').startsWith('image/');
              const isVideo = (attachment.type || '').startsWith('video/');
              if (isImage) {
                return (
                  <div key={attachment.id} className="overflow-hidden rounded-card border border-line">
                    <img
                      src={attachment.url}
                      alt={attachment.name}
                      className="w-full h-auto max-h-[480px] object-contain bg-black"
                      loading="lazy"
                    />
                    <div className="px-3 py-2 bg-surface-0 text-xs text-fg-muted flex items-center justify-between">
                      <span>{attachment.name}</span>
                      <a href={attachment.url} download={attachment.name} className="text-accent-600 hover:text-accent-800">Download</a>
                    </div>
                  </div>
                );
              }
              if (isVideo) {
                return (
                  <div key={attachment.id} className="overflow-hidden rounded-card border border-line">
                    <video controls className="w-full max-h-[520px] bg-black">
                      <source src={attachment.url} type={attachment.type} />
                      Your browser does not support the video tag.
                    </video>
                    <div className="px-3 py-2 bg-surface-0 text-xs text-fg-muted flex items-center justify-between">
                      <span>{attachment.name}</span>
                      <a href={attachment.url} download={attachment.name} className="text-accent-600 hover:text-accent-800">Download</a>
                    </div>
                  </div>
                );
              }
              // Fallback: documents and others (PDF, DOC, etc.)
              return (
                <div key={attachment.id} className="border border-line rounded-card p-3 flex items-center">
                  <div className="w-10 h-10 bg-surface-3 rounded flex items-center justify-center mr-3">
                    📎
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-fg-default truncate">{attachment.name}</p>
                    <p className="text-xs text-fg-subtle truncate">{attachment.type || 'file'}</p>
                  </div>
                  <a
                    href={attachment.url}
                    download={attachment.name}
                    className="ml-3 text-accent-600 hover:text-accent-800 text-sm whitespace-nowrap"
                  >
                    Download
                  </a>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Post Stats */}
      <div className="flex items-center justify-between py-3 border-t border-line">
        <div className="flex items-center space-x-4 text-sm text-fg-subtle">
          <span className="flex items-center space-x-1">
            <Heart className={`h-4 w-4 ${isLiked ? 'text-danger-solid fill-current' : ''}`} />
            <span>{post.likeCount} {post.likeCount === 1 ? 'like' : 'likes'}</span>
          </span>
          <span className="flex items-center space-x-1">
            <MessageCircle className="h-4 w-4" />
            <span>{post.comments.length} {post.comments.length === 1 ? 'comment' : 'comments'}</span>
          </span>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex items-center space-x-1 py-2 border-t border-line">
        <button
          onClick={handleLike}
          className={`flex-1 flex items-center justify-center space-x-2 py-2 rounded-control transition-colors ${
            isLiked 
              ? 'text-danger-solid hover:bg-danger-tint' 
              : 'text-fg-subtle hover:bg-surface-0'
          }`}
        >
          <Heart className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`} />
          <span>{isLiked ? 'Liked' : 'Like'}</span>
        </button>
        
        <button
          onClick={() => setShowComments(!showComments)}
          className="flex-1 flex items-center justify-center space-x-2 py-2 rounded-control text-fg-subtle hover:bg-surface-0 transition-colors"
        >
          <MessageCircle className="h-4 w-4" />
          <span>Comment</span>
        </button>
        
        <button className="flex-1 flex items-center justify-center space-x-2 py-2 rounded-control text-fg-subtle hover:bg-surface-0 transition-colors">
          <Share className="h-4 w-4" />
          <span>Share</span>
        </button>
      </div>

      {/* Comments Section */}
      {showComments && (
        <div className="border-t border-line pt-4">
          {/* Comment Input */}
          <form onSubmit={handleComment} className="mb-4">
            <div className="flex space-x-2">
              <div className="w-8 h-8 bg-accent-50 rounded-full flex items-center justify-center flex-shrink-0">
                <User className="h-4 w-4 text-accent-600" />
              </div>
              <div className="flex-1">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write a comment..."
                  className="w-full px-3 py-2 border border-line-strong rounded-full focus:outline-none focus:ring-2 focus:ring-accent-600 focus:border-accent-600"
                  disabled={isSubmitting}
                />
              </div>
              <button
                type="submit"
                disabled={!commentText.trim() || isSubmitting}
                className="px-3 py-2 bg-accent-600 text-fg-on-accent rounded-full hover:bg-accent-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center"
              >
                {isSubmitting ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </button>
            </div>
          </form>

          {/* Comments List */}
          <div className="space-y-3">
            {post.comments.map((comment) => (
              <div key={comment.id} className="flex space-x-2">
                <Avatar name={comment.authorName} url={comment.authorAvatar} size={32} />
                <div className="flex-1">
                  <div className="bg-surface-0 rounded-card px-3 py-2">
                    <div className="flex items-center space-x-2 mb-1">
                      <span className="font-medium text-sm text-fg-default">{comment.authorName}</span>
                      <span className={`px-1 py-0.5 text-xs rounded ${
                        comment.authorType === 'researcher' 
                          ? 'bg-success-tint text-success-solid' 
                          : 'bg-accent-50 text-accent-800'
                      }`}>
                        {comment.authorType === 'researcher' ? 'Researcher' : 'Patient'}
                      </span>
                    </div>
                    <p className="text-sm text-fg-muted">{comment.content}</p>
                  </div>
                  <p className="text-xs text-fg-subtle mt-1 ml-3">
                    {formatTimeAgo(comment.createdAt)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title="Delete this post?"
        message="Your post and its comments will be removed from the community. This can't be undone."
        confirmLabel="Delete post"
        destructive
        pending={isSubmitting}
        onConfirm={handleDelete}
      />
    </div>
  );
};

export default CommunityPost;
